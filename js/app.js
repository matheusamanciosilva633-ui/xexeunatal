import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
    getAuth,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
    getFirestore,
    collection,
    addDoc,
    updateDoc,
    deleteDoc,
    doc,
    setDoc,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// Configuração do Firebase
const firebaseConfig = {
    apiKey: "AIzaSyC0Gtk-BaC_-lOvin-CHlSCcz10wSK9uhU",
    authDomain: "nasa-92ea6.firebaseapp.com",
    databaseURL: "https://nasa-92ea6-default-rtdb.firebaseio.com",
    projectId: "nasa-92ea6",
    storageBucket: "nasa-92ea6.firebasestorage.app",
    messagingSenderId: "17709487121",
    appId: "1:17709487121:web:e7a1f6c119643a216a4db0"
};

// Inicialização Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const productsCollectionRef = collection(db, 'achados_natalinos');
const bannerConfigDocRef = doc(db, 'configuracoes_vitrine', 'banner_principal');

// Estado global
let allProducts = [];
let adminRawProducts = [];
let selectedCategory = 'todos';
let currentUser = null;
let pendingDeleteId = null;
let failedLoginAttempts = 0;
let lockoutUntil = 0;
let inactivityTimer = null;

// Categorias com ícones
const categoriesConfig = [
    { id: 'todos', label: 'Todos', icon: 'fa-border-all', color: 'text-shopee-orange bg-orange-50' },
    { id: 'Enfeites', label: 'Enfeites', icon: 'fa-tree', color: 'text-xmas-green bg-green-50' },
    { id: 'Roupas', label: 'Roupas', icon: 'fa-shirt', color: 'text-xmas-red bg-red-50' },
    { id: 'Calçados', label: 'Calçados', icon: 'fa-shoe-prints', color: 'text-amber-600 bg-amber-50' },
    { id: 'Acessórios', label: 'Acessórios', icon: 'fa-gem', color: 'text-purple-600 bg-purple-50' },
    { id: 'Brinquedos', label: 'Brinquedos', icon: 'fa-gamepad', color: 'text-blue-600 bg-blue-50' },
    { id: 'Presentes', label: 'Presentes', icon: 'fa-gift', color: 'text-pink-600 bg-pink-50' },
    { id: 'Iluminação', label: 'Luzes LED', icon: 'fa-lightbulb', color: 'text-yellow-600 bg-yellow-50' }
];

/* ========== RENDERIZAÇÃO DE CATEGORIAS ========== */
function renderCategories() {
    const container = document.getElementById('category-buttons');
    container.innerHTML = categoriesConfig.map(cat => {
        const isSelected = selectedCategory === cat.id;
        return `
            <button
                onclick="selectCategory('${cat.id}')"
                class="flex flex-col items-center justify-center p-2.5 rounded-xl border transition ${isSelected ? 'border-shopee-orange bg-orange-50/70 shadow-sm' : 'border-gray-100 hover:border-orange-200 bg-white'}"
            >
                <div class="w-10 h-10 rounded-full flex items-center justify-center mb-1.5 ${cat.color}">
                    <i class="fa-solid ${cat.icon} text-lg"></i>
                </div>
                <span class="text-[11px] sm:text-xs font-semibold text-gray-700 text-center leading-tight">${cat.label}</span>
            </button>
        `;
    }).join('');
}

/* ========== FIRESTORE: LISTENER DE PRODUTOS ========== */
function listenToProducts() {
    onSnapshot(productsCollectionRef, (snapshot) => {
        const fetched = [];
        snapshot.forEach((docSnap) => {
            fetched.push({ id: docSnap.id, ...docSnap.data() });
        });

        fetched.sort((a, b) => {
            if ((b.featured ? 1 : 0) !== (a.featured ? 1 : 0)) {
                return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
            }
            const timeA = a.createdAt?.seconds || 0;
            const timeB = b.createdAt?.seconds || 0;
            return timeB - timeA;
        });

        adminRawProducts = fetched;
        allProducts = fetched.filter(item => item.active !== false);

        updateAdminStats();
        applyFilters();
        filterAdminList();
    }, (error) => {
        console.error("Erro ao sincronizar produtos:", error);
        adminRawProducts = [];
        allProducts = [];
        applyFilters();
    });
}

/* ========== FILTROS DA VITRINE ========== */
window.applyFilters = function() {
    const searchTerm = document.getElementById('search-input').value.toLowerCase().trim();
    const ageFilter = document.getElementById('filter-age').value;
    const profileFilter = document.getElementById('filter-profile').value;
    const sortBy = document.getElementById('sort-select').value;

    let filtered = allProducts.filter(item => {
        const matchesCategory = selectedCategory === 'todos' || item.category === selectedCategory;
        const matchesAge = ageFilter === 'todos' || item.age === ageFilter;
        const matchesProfile = profileFilter === 'todos' || item.profile === profileFilter;
        const matchesSearch = !searchTerm ||
            (item.name && item.name.toLowerCase().includes(searchTerm)) ||
            (item.category && item.category.toLowerCase().includes(searchTerm)) ||
            (item.profile && item.profile.toLowerCase().includes(searchTerm)) ||
            (item.age && item.age.toLowerCase().includes(searchTerm));

        return matchesCategory && matchesAge && matchesProfile && matchesSearch;
    });

    if (sortBy === 'menor-preco') {
        filtered.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortBy === 'maior-preco') {
        filtered.sort((a, b) => Number(b.price) - Number(a.price));
    }

    renderProductsGrid(filtered);
};

/* ========== RENDERIZAÇÃO DO GRID DE PRODUTOS ========== */
function renderProductsGrid(products) {
    const grid = document.getElementById('products-grid');
    const countLabel = document.getElementById('products-count');

    countLabel.textContent = `${products.length} ${products.length === 1 ? 'achado encontrado' : 'achados encontrados'}`;

    if (products.length === 0) {
        const isDatabaseEmpty = allProducts.length === 0;
        grid.innerHTML = `
            <div class="col-span-full bg-white rounded-xl p-12 text-center border border-gray-100 shadow-sm">
                <i class="fa-solid ${isDatabaseEmpty ? 'fa-gifts text-shopee-orange' : 'fa-sleigh text-gray-300'} text-4xl mb-3"></i>
                <h3 class="font-bold text-gray-700 text-base">
                    ${isDatabaseEmpty ? 'Vitrine pronta para receber seus Achados Natalinos!' : 'Nenhum achado natalino encontrado com esses filtros'}
                </h3>
                <p class="text-xs text-gray-500 mt-1 mb-4">
                    ${isDatabaseEmpty ? 'Os novos produtos publicados no painel aparecerão aqui em tempo real.' : 'Tente buscar por outro termo ou limpe os filtros selecionados.'}
                </p>
                ${isDatabaseEmpty ? '' : `
                    <button onclick="resetAllFilters()" class="bg-shopee-orange text-white text-xs font-bold px-4 py-2 rounded-lg hover:bg-shopee-dark transition">
                        Ver Todos os Produtos
                    </button>
                `}
            </div>
        `;
        return;
    }

    grid.innerHTML = products.map(prod => {
        const price = Number(prod.price || 0);
        const oldPrice = Number(prod.oldPrice || 0);
        const discountPercent = oldPrice > price ? Math.round(((oldPrice - price) / oldPrice) * 100) : 0;

        return `
            <article class="product-card bg-white rounded-xl border ${prod.featured ? 'border-xmas-gold ring-1 ring-xmas-gold/50' : 'border-gray-200/80'} overflow-hidden flex flex-col justify-between transition duration-200 relative group">

                ${discountPercent > 0 ? `
                    <div class="absolute top-0 right-0 bg-yellow-400 text-shopee-dark font-extrabold text-[10px] px-2 py-0.5 rounded-bl-lg z-10 shadow-sm">
                        -${discountPercent}% OFF
                    </div>
                ` : ''}

                <div class="absolute top-2 left-2 z-10 flex flex-col gap-1">
                    ${prod.featured ? `
                        <span class="bg-xmas-gold text-xmas-darkRed text-[9px] font-extrabold px-1.5 py-0.5 rounded shadow-xs">
                            <i class="fa-solid fa-star text-[8px] mr-0.5"></i> Destaque
                        </span>
                    ` : ''}
                    <span class="bg-xmas-red/90 backdrop-blur-xs text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow-xs">
                        ${prod.category || 'Natal'}
                    </span>
                    ${prod.profile === 'Cristão' ? `
                        <span class="bg-xmas-green/95 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow-xs">
                            <i class="fa-solid fa-cross text-[8px] mr-0.5"></i> Cristão
                        </span>
                    ` : ''}
                </div>

                <div class="relative aspect-square w-full bg-gray-100 overflow-hidden">
                    <img
                        src="${prod.image}"
                        alt="${prod.name}"
                        loading="lazy"
                        class="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                        onerror="this.src='https://placehold.co/400x400/c41e3a/ffffff?text=Achado+Natalino'"
                    >
                </div>

                <div class="p-2.5 sm:p-3 flex-1 flex flex-col justify-between">
                    <div>
                        <div class="flex flex-wrap gap-1 mb-1.5">
                            <span class="text-[10px] bg-orange-50 text-shopee-orange border border-orange-200 px-1.5 py-0.2 rounded font-medium">
                                ${prod.age || 'Geral'}
                            </span>
                            <span class="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.2 rounded">
                                ${prod.profile || 'Natal'}
                            </span>
                        </div>

                        <h3 class="text-xs sm:text-sm text-gray-800 font-medium line-clamp-2 leading-snug mb-2" title="${prod.name}">
                            ${prod.name}
                        </h3>
                    </div>

                    <div class="pt-1">
                        <div class="flex items-baseline gap-1.5 mb-2.5">
                            <span class="text-shopee-orange font-extrabold text-base sm:text-lg">
                                R$ ${price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                            ${oldPrice > price ? `
                                <span class="text-gray-400 text-[11px] line-through">
                                    R$ ${oldPrice.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                            ` : ''}
                        </div>

                        <a
                            href="${prod.link}"
                            target="_blank"
                            rel="noopener noreferrer"
                            onclick="trackAffiliateClick('${prod.name.replace(/'/g, "\\'")}')"
                            class="w-full bg-gradient-to-r from-shopee-orange to-shopee-light hover:from-shopee-dark hover:to-shopee-orange text-white font-bold text-xs sm:text-sm py-2 px-3 rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition active:scale-95"
                        >
                            <i class="fa-solid fa-bag-shopping"></i>
                            <span>Ver na Shopee</span>
                            <i class="fa-solid fa-arrow-up-right-from-square text-[10px] opacity-80"></i>
                        </a>
                    </div>
                </div>
            </article>
        `;
    }).join('');
}

/* ========== FUNÇÕES DE FILTRO RÁPIDO ========== */
window.selectCategory = function(catId) {
    selectedCategory = catId;
    renderCategories();
    applyFilters();
};

window.quickCategory = function(catId) {
    selectCategory(catId);
    window.scrollTo({ top: 300, behavior: 'smooth' });
};

window.quickProfile = function(profile) {
    document.getElementById('filter-profile').value = profile;
    applyFilters();
    window.scrollTo({ top: 300, behavior: 'smooth' });
};

window.quickSearch = function(term) {
    document.getElementById('search-input').value = term;
    applyFilters();
};

window.resetAllFilters = function(e) {
    if (e) e.preventDefault();
    selectedCategory = 'todos';
    document.getElementById('search-input').value = '';
    document.getElementById('filter-age').value = 'todos';
    document.getElementById('filter-profile').value = 'todos';
    document.getElementById('sort-select').value = 'recentes';
    renderCategories();
    applyFilters();
};

window.trackAffiliateClick = function(productName) {
    showToast(`Abrindo "${productName.substring(0, 28)}..." na Shopee!`);
};

/* ========== RESOLUÇÃO DO BANNER ========== */
const ibbExtensions = ['jpg', 'png', 'webp', 'jpeg'];
let ibbAttemptIndex = 0;

window.tryResolveBannerImage = function(img) {
    if (img.dataset.customUrl === 'true') {
        img.style.display = 'none';
        document.getElementById('banner-fallback-content').classList.remove('hidden');
        return;
    }

    if (ibbAttemptIndex < ibbExtensions.length) {
        const ext = ibbExtensions[ibbAttemptIndex++];
        img.src = `https://i.ibb.co/LDn2y5Hh/achadinhos-de-natal-shopee.${ext}`;
    } else {
        img.style.display = 'none';
        document.getElementById('banner-fallback-content').classList.remove('hidden');
    }
};

function listenToBannerConfig() {
    const defaultBannerUrl = 'https://i.ibb.co/LDn2y5Hh/achadinhos-de-natal-shopee.jpg';
    const inputEl = document.getElementById('banner-url-input');
    if (inputEl && !inputEl.value) inputEl.value = defaultBannerUrl;

    onSnapshot(bannerConfigDocRef, (docSnap) => {
        if (docSnap.exists() && docSnap.data().url) {
            const savedUrl = docSnap.data().url;
            const bannerImg = document.getElementById('main-banner-img');
            const fallbackDiv = document.getElementById('banner-fallback-content');

            bannerImg.dataset.customUrl = 'true';
            bannerImg.style.display = 'block';
            fallbackDiv.classList.add('hidden');
            bannerImg.src = savedUrl;
            if (inputEl) inputEl.value = savedUrl;
        }
    }, (err) => {
        console.warn("Usando banner padrão:", err);
    });
}

window.saveBannerUrl = async function() {
    if (!currentUser) {
        showToast('Faça login para alterar o banner.');
        return;
    }
    const url = document.getElementById('banner-url-input').value.trim();
    if (!url) {
        showToast('Cole o link direto da imagem (começando com https://i.ibb.co/...)');
        return;
    }
    try {
        await setDoc(bannerConfigDocRef, { url, updatedAt: serverTimestamp() }, { merge: true });
        showToast('Banner atualizado na vitrine em tempo real!');
    } catch (err) {
        console.error(err);
        showToast('Erro ao salvar banner. Verifique as permissões do Firestore.');
    }
};

/* ========== MODAIS ========== */
window.openPrivacyModal = function() {
    const modal = document.getElementById('privacy-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.closePrivacyModal = function() {
    const modal = document.getElementById('privacy-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.openAdminGate = function() {
    closePrivacyModal();
    const modal = document.getElementById('admin-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.closeAdminModal = function() {
    const modal = document.getElementById('admin-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

/* ========== AUTENTICAÇÃO ========== */
onAuthStateChanged(auth, (user) => {
    currentUser = user;
    const loginView = document.getElementById('admin-login-view');
    const dashboardView = document.getElementById('admin-dashboard-view');
    const logoutBtn = document.getElementById('btn-logout');
    const statusText = document.getElementById('admin-user-status');

    if (user && !user.isAnonymous) {
        loginView.classList.add('hidden');
        dashboardView.classList.remove('hidden');
        logoutBtn.classList.remove('hidden');
        statusText.textContent = `Logado como: ${user.email}`;
        resetInactivityTimer();
    } else {
        loginView.classList.remove('hidden');
        dashboardView.classList.add('hidden');
        logoutBtn.classList.add('hidden');
        statusText.textContent = 'Acesso Restrito ao Banco de Dados';
        clearTimeout(inactivityTimer);
    }
});

function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (!currentUser) return;
    inactivityTimer = setTimeout(async () => {
        await signOut(auth);
        closeAdminModal();
        showToast('Sessão encerrada automaticamente por inatividade.');
    }, 30 * 60 * 1000);
}

['click', 'keydown', 'mousemove'].forEach(evt => {
    document.addEventListener(evt, () => {
        if (currentUser) resetInactivityTimer();
    }, { passive: true });
});

window.togglePasswordVisibility = function() {
    const pwdInput = document.getElementById('admin-password');
    const icon = document.getElementById('password-eye-icon');
    if (pwdInput.type === 'password') {
        pwdInput.type = 'text';
        icon.classList.replace('fa-eye', 'fa-eye-slash');
    } else {
        pwdInput.type = 'password';
        icon.classList.replace('fa-eye-slash', 'fa-eye');
    }
};

window.handleAdminLogin = async function(e) {
    e.preventDefault();
    const errorBox = document.getElementById('login-error-msg');
    const submitBtn = document.getElementById('btn-login-submit');

    if (Date.now() < lockoutUntil) {
        const secs = Math.ceil((lockoutUntil - Date.now()) / 1000);
        errorBox.textContent = `Muitas tentativas inválidas. Aguarde ${secs} segundos para tentar novamente.`;
        errorBox.classList.remove('hidden');
        return;
    }

    const email = document.getElementById('admin-email').value.trim();
    const password = document.getElementById('admin-password').value;

    errorBox.classList.add('hidden');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verificando...';

    try {
        await signInWithEmailAndPassword(auth, email, password);
        failedLoginAttempts = 0;
        showToast('Acesso autorizado! Bem-vindo ao painel.');
        document.getElementById('admin-password').value = '';
    } catch (error) {
        console.error(error);
        failedLoginAttempts++;
        if (failedLoginAttempts >= 5) {
            lockoutUntil = Date.now() + 60 * 1000;
            errorBox.textContent = 'Bloqueio temporário de 60 segundos após 5 tentativas falhas.';
        } else {
            errorBox.textContent = `Acesso negado: E-mail ou senha inválidos (${failedLoginAttempts}/5 tentativas).`;
        }
        errorBox.classList.remove('hidden');
    } finally {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i> Entrar no Painel';
    }
};

window.handleAdminLogout = async function() {
    await signOut(auth);
    showToast('Sessão encerrada com segurança.');
};

/* ========== PRÉ-VISUALIZAÇÃO ========== */
window.updateLivePreview = function() {
    const name = document.getElementById('prod-name').value.trim();
    const price = parseFloat(document.getElementById('prod-price').value);
    const category = document.getElementById('prod-category').value;
    const image = document.getElementById('prod-image').value.trim();

    document.getElementById('preview-name').textContent = name || 'Nome do seu produto aparecerá aqui...';
    document.getElementById('preview-price').textContent = !isNaN(price)
        ? `R$ ${price.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : 'R$ 0,00';
    document.getElementById('preview-cat').textContent = category;
    if (image) {
        document.getElementById('preview-img').src = image;
    }
};

function updateAdminStats() {
    const total = adminRawProducts.length;
    const active = adminRawProducts.filter(p => p.active !== false).length;
    const paused = total - active;

    document.getElementById('stat-total-products').textContent = total;
    document.getElementById('stat-active-products').textContent = active;
    document.getElementById('stat-paused-products').textContent = paused;
}

/* ========== CRUD DE PRODUTOS ========== */
window.saveProduct = async function(e) {
    e.preventDefault();
    if (!currentUser) {
        showToast('Você precisa estar logado para publicar.');
        return;
    }

    const btn = document.getElementById('btn-save-product');
    const prodId = document.getElementById('prod-id').value;
    const linkVal = document.getElementById('prod-link').value.trim();

    if (!linkVal.startsWith('https://')) {
        showToast('Por segurança, o link da Shopee deve começar com https://');
        return;
    }

    const productData = {
        name: document.getElementById('prod-name').value.trim(),
        price: parseFloat(document.getElementById('prod-price').value),
        oldPrice: document.getElementById('prod-old-price').value ? parseFloat(document.getElementById('prod-old-price').value) : 0,
        category: document.getElementById('prod-category').value,
        age: document.getElementById('prod-age').value,
        profile: document.getElementById('prod-profile').value,
        image: document.getElementById('prod-image').value.trim(),
        link: linkVal,
        featured: document.getElementById('prod-featured').checked,
        updatedBy: currentUser.email,
        updatedAt: serverTimestamp()
    };

    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Salvando...';

    try {
        if (prodId) {
            await updateDoc(doc(db, 'achados_natalinos', prodId), productData);
            showToast('Produto atualizado em tempo real!');
        } else {
            productData.active = true;
            productData.createdAt = serverTimestamp();
            await addDoc(productsCollectionRef, productData);
            showToast('Novo achado natalino publicado na vitrine!');
        }
        resetProductForm();
    } catch (err) {
        console.error(err);
        showToast('Erro ao salvar produto. Verifique as regras do Firestore.');
    } finally {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Publicar na Vitrine Agora';
    }
};

window.filterAdminList = function() {
    const term = (document.getElementById('admin-search-input')?.value || '').toLowerCase().trim();
    const filtered = term
        ? adminRawProducts.filter(p =>
            (p.name && p.name.toLowerCase().includes(term)) ||
            (p.category && p.category.toLowerCase().includes(term)) ||
            (p.profile && p.profile.toLowerCase().includes(term))
        )
        : adminRawProducts;
    renderAdminList(filtered);
};

function renderAdminList(products) {
    const listEl = document.getElementById('admin-products-list');
    const countEl = document.getElementById('admin-total-count');
    countEl.textContent = `${products.length} ${products.length === 1 ? 'item' : 'itens'}`;

    if (products.length === 0) {
        listEl.innerHTML = `
            <p class="text-xs text-gray-500 py-6 text-center">
                Nenhum produto encontrado. Preencha o formulário acima para lançar seus achados!
            </p>
        `;
        return;
    }

    listEl.innerHTML = products.map(p => {
        const isActive = p.active !== false;
        return `
            <div class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${isActive ? '' : 'opacity-60 bg-gray-50/70 px-2 rounded-lg'}">
                <div class="flex items-center gap-3 min-w-0">
                    <img src="${p.image}" class="w-12 h-12 rounded-lg object-cover bg-gray-100 shrink-0" onerror="this.src='https://placehold.co/100x100?text=Foto'">
                    <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${isActive ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}">
                                ${isActive ? 'Ativo' : 'Pausado'}
                            </span>
                            ${p.featured ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-yellow-100 text-yellow-800"><i class="fa-solid fa-star"></i> Destaque</span>' : ''}
                            <p class="text-xs sm:text-sm font-bold text-gray-800 truncate">${p.name}</p>
                        </div>
                        <p class="text-[11px] text-gray-500 mt-0.5">
                            <span class="text-shopee-orange font-bold">R$ ${Number(p.price).toFixed(2)}</span> • ${p.category} • ${p.age} • ${p.profile}
                        </p>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    <button onclick="toggleProductStatus('${p.id}', ${isActive})" class="px-2.5 py-1.5 rounded-lg text-xs font-medium border ${isActive ? 'border-amber-200 text-amber-700 hover:bg-amber-50' : 'border-green-200 text-green-700 hover:bg-green-50'}" title="${isActive ? 'Ocultar da vitrine' : 'Reativar na vitrine'}">
                        <i class="fa-solid ${isActive ? 'fa-eye-slash' : 'fa-eye'}"></i>
                    </button>
                    <button onclick="duplicateProduct('${p.id}')" class="p-2 text-gray-600 hover:bg-gray-100 rounded-lg text-xs" title="Duplicar como base">
                        <i class="fa-solid fa-copy"></i>
                    </button>
                    <button onclick="editProduct('${p.id}')" class="p-2 text-blue-600 hover:bg-blue-50 rounded-lg text-xs" title="Editar">
                        <i class="fa-solid fa-pen-to-square"></i>
                    </button>
                    <button onclick="requestDelete('${p.id}', '${p.name.replace(/'/g, "\\'")}')" class="p-2 text-red-600 hover:bg-red-50 rounded-lg text-xs" title="Excluir">
                        <i class="fa-solid fa-trash"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

window.toggleProductStatus = async function(id, currentlyActive) {
    if (!currentUser) return;
    try {
        await updateDoc(doc(db, 'achados_natalinos', id), {
            active: !currentlyActive,
            updatedAt: serverTimestamp()
        });
        showToast(currentlyActive ? 'Produto ocultado da vitrine.' : 'Produto visível na vitrine novamente!');
    } catch (err) {
        console.error(err);
        showToast('Erro ao alterar status do produto.');
    }
};

window.duplicateProduct = function(id) {
    const prod = adminRawProducts.find(p => p.id === id);
    if (!prod) return;

    document.getElementById('prod-id').value = '';
    document.getElementById('prod-name').value = `${prod.name} (Cópia)`;
    document.getElementById('prod-price').value = prod.price;
    document.getElementById('prod-old-price').value = prod.oldPrice || '';
    document.getElementById('prod-category').value = prod.category;
    document.getElementById('prod-age').value = prod.age;
    document.getElementById('prod-profile').value = prod.profile;
    document.getElementById('prod-image').value = prod.image;
    document.getElementById('prod-link').value = prod.link;
    document.getElementById('prod-featured').checked = Boolean(prod.featured);

    document.getElementById('form-title').textContent = 'Duplicando Produto (Novo)';
    document.getElementById('btn-cancel-edit').classList.remove('hidden');
    updateLivePreview();
    showToast('Dados copiados para o formulário. Edite e clique em Publicar!');
};

window.editProduct = function(id) {
    const prod = adminRawProducts.find(p => p.id === id);
    if (!prod) return;

    document.getElementById('prod-id').value = prod.id;
    document.getElementById('prod-name').value = prod.name;
    document.getElementById('prod-price').value = prod.price;
    document.getElementById('prod-old-price').value = prod.oldPrice || '';
    document.getElementById('prod-category').value = prod.category;
    document.getElementById('prod-age').value = prod.age;
    document.getElementById('prod-profile').value = prod.profile;
    document.getElementById('prod-image').value = prod.image;
    document.getElementById('prod-link').value = prod.link;
    document.getElementById('prod-featured').checked = Boolean(prod.featured);

    document.getElementById('form-title').textContent = 'Editando Produto';
    document.getElementById('btn-cancel-edit').classList.remove('hidden');
    document.getElementById('btn-save-product').innerHTML = '<i class="fa-solid fa-check"></i> Salvar Alterações';
    updateLivePreview();
};

window.resetProductForm = function() {
    document.getElementById('product-form').reset();
    document.getElementById('prod-id').value = '';
    document.getElementById('prod-featured').checked = false;
    document.getElementById('form-title').textContent = 'Lançar Novo Achado Natalino';
    document.getElementById('btn-cancel-edit').classList.add('hidden');
    document.getElementById('btn-save-product').innerHTML = '<i class="fa-solid fa-paper-plane"></i> Publicar na Vitrine Agora';
    document.getElementById('preview-img').src = 'https://placehold.co/300x300/f3f4f6/9ca3af?text=Foto+do+Produto';
    updateLivePreview();
};

window.requestDelete = function(id, name) {
    pendingDeleteId = id;
    document.getElementById('delete-target-name').textContent = name;
    document.getElementById('delete-confirm-banner').classList.remove('hidden');
};

window.cancelDelete = function() {
    pendingDeleteId = null;
    document.getElementById('delete-confirm-banner').classList.add('hidden');
};

window.confirmDelete = async function() {
    if (!currentUser || !pendingDeleteId) return;
    const idToDelete = pendingDeleteId;
    cancelDelete();
    try {
        await deleteDoc(doc(db, 'achados_natalinos', idToDelete));
        showToast('Produto excluído permanentemente do banco.');
    } catch (err) {
        console.error(err);
        showToast('Erro ao remover produto.');
    }
};

/* ========== TOAST ========== */
function showToast(message) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'bg-gray-900 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg border border-gray-700 flex items-center gap-2 transition-all duration-300';
    toast.innerHTML = `<i class="fa-solid fa-circle-check text-xmas-gold"></i> <span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3200);
}

/* ========== INICIALIZAÇÃO ========== */
renderCategories();
listenToBannerConfig();
listenToProducts();
