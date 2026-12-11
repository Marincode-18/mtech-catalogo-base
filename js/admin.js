// js/admin.js
import { supabase } from './supabaseClient.js';
import { cargarConfiguracionMarca } from './theme.js';

let categoriasCache = [];
let productosCache = [];
let configCache = null;
let tabActiva = 'productos';

// Rastreo de cambios sin guardar por pestaña
const estadoSucio = {
    productos: false,
    categorias: false,
    config: false
};

function hayCambiosPendientes() {
    return Object.values(estadoSucio).some(Boolean);
}

function actualizarIndicadorCambios() {
    const badge = document.getElementById('unsaved-indicator');
    if (badge) {
        badge.classList.toggle('hidden', !hayCambiosPendientes());
    }
}

function marcarSucio(tab, valor = true) {
    estadoSucio[tab] = valor;
    actualizarIndicadorCambios();
}

function mostrarToast(texto, esError = false) {
    const contenedor = document.getElementById('toast-container');
    if (!contenedor) return;

    const toast = document.createElement('div');
    toast.className = 'toast-item px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg border flex items-center gap-2';
    toast.style.backgroundColor = 'var(--bg-tarjeta)';
    toast.style.borderColor = esError ? '#EF4444' : 'var(--color-primario)';
    toast.style.color = 'var(--texto-principal)';
    toast.innerHTML = `<span class="w-2 h-2 rounded-full" style="background-color: ${esError ? '#EF4444' : 'var(--color-primario)'};"></span><span>${texto}</span>`;

    contenedor.appendChild(toast);
    setTimeout(() => toast.remove(), 2600);
}

// ==========================================
// MODAL REUTILIZABLE (CONFIRMAR / GUARDAR)
// ==========================================
function cerrarModal() {
    document.getElementById('confirm-modal')?.classList.add('hidden');
}

function abrirModal({ titulo, mensaje, tipo = 'warning', botones = [] }) {
    const modal = document.getElementById('confirm-modal');
    const elTitulo = document.getElementById('modal-title');
    const elMensaje = document.getElementById('modal-message');
    const elAcciones = document.getElementById('modal-actions');
    const iconWrap = document.getElementById('modal-icon-wrap');

    elTitulo.textContent = titulo;
    elMensaje.textContent = mensaje;

    iconWrap.className = tipo === 'danger'
        ? 'p-2.5 rounded-xl shrink-0 bg-red-500/15 text-red-500'
        : 'p-2.5 rounded-xl shrink-0 bg-amber-500/15 text-amber-500';

    elAcciones.innerHTML = '';
    botones.forEach(cfg => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = cfg.texto;

        if (cfg.estilo === 'primary') {
            btn.className = 'btn-primary px-4 py-2 rounded-xl text-xs font-bold';
        } else if (cfg.estilo === 'danger') {
            btn.className = 'px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white hover:bg-red-700 transition';
        } else {
            btn.className = 'px-3.5 py-2 rounded-xl text-xs font-semibold border hover:opacity-80 transition';
            btn.style.borderColor = 'var(--borde-suave)';
            btn.style.color = 'var(--texto-secundario)';
        }

        btn.addEventListener('click', async () => {
            btn.disabled = true;
            await cfg.onClick?.();
            cerrarModal();
        });
        elAcciones.appendChild(btn);
    });

    modal.classList.remove('hidden');
    lucide.createIcons();
}

function confirmarEliminacion(titulo, mensaje, onConfirmar) {
    abrirModal({
        titulo,
        mensaje,
        tipo: 'danger',
        botones: [
            { texto: 'Cancelar', estilo: 'secondary' },
            { texto: 'Sí, eliminar', estilo: 'danger', onClick: onConfirmar }
        ]
    });
}

function protegerAccion(tabAValidar, accionDestino) {
    if (!estadoSucio[tabAValidar]) {
        accionDestino();
        return;
    }

    abrirModal({
        titulo: 'Tienes cambios sin guardar',
        mensaje: 'Modificaste datos en esta sección y todavía no los has guardado. ¿Qué deseas hacer antes de continuar?',
        tipo: 'warning',
        botones: [
            { texto: 'Seguir editando', estilo: 'secondary' },
            {
                texto: 'Descartar cambios',
                estilo: 'danger',
                onClick: () => {
                    descartarCambios(tabAValidar);
                    accionDestino();
                }
            },
            {
                texto: 'Guardar y continuar',
                estilo: 'primary',
                onClick: async () => {
                    const guardadoOk = await guardarPorTab(tabAValidar);
                    if (guardadoOk) accionDestino();
                }
            }
        ]
    });
}

function descartarCambios(tab) {
    if (tab === 'productos') {
        resetearFormularioProducto();
    } else if (tab === 'categorias') {
        document.getElementById('category-form').reset();
        document.getElementById('cat-orden').value = categoriasCache.length + 1;
        marcarSucio('categorias', false);
    } else if (tab === 'config') {
        sincronizarHeaderYConfig(configCache);
        document.getElementById('cfg-logo-file').value = '';
        marcarSucio('config', false);
    }
}

async function guardarPorTab(tab) {
    if (tab === 'productos') return await guardarProducto();
    if (tab === 'categorias') return await guardarCategoria();
    if (tab === 'config') return await guardarConfiguracion();
    return true;
}

// ==========================================
// STORAGE
// ==========================================
async function subirImagenStorage(archivo, carpeta = 'productos') {
    if (!archivo) return null;
    if (archivo.size > 4 * 1024 * 1024) {
        throw new Error('La imagen supera los 4 MB. Comprímela antes de subir.');
    }

    const ext = archivo.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const ruta = `${carpeta}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

    const { error: uploadError } = await supabase.storage
        .from('imagenes')
        .upload(ruta, archivo, { upsert: true });

    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from('imagenes').getPublicUrl(ruta);
    return data.publicUrl;
}

// ==========================================
// AUTENTICACIÓN
// ==========================================
async function verificarSesion() {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        mostrarDashboard(session.user);
    } else {
        document.getElementById('login-section').classList.remove('hidden');
        document.getElementById('admin-section').classList.add('hidden');
    }
}

async function mostrarDashboard(user) {
    document.getElementById('login-section').classList.add('hidden');
    document.getElementById('admin-section').classList.remove('hidden');
    document.getElementById('admin-user-email').textContent = user.email;

    configCache = await cargarConfiguracionMarca();
    sincronizarHeaderYConfig(configCache);
    await cargarCategorias();
    await cargarProductos();
    lucide.createIcons();
}

function sincronizarHeaderYConfig(config) {
    if (!config) return;
    document.getElementById('admin-store-title').textContent = config.nombre_negocio || 'Panel Admin';
    const logoHeader = document.getElementById('admin-header-logo');
    const logoLogin = document.getElementById('store-logo');
    if (logoHeader && logoLogin) logoHeader.src = logoLogin.src;

    document.getElementById('cfg-nombre').value = config.nombre_negocio || '';
    document.getElementById('cfg-whatsapp').value = config.whatsapp || '';
    document.getElementById('cfg-tasa').value = config.tasa_bcv || 50;
    document.getElementById('cfg-mostrar-bs').checked = config.mostrar_bs !== false;
    document.getElementById('cfg-horario').value = config.horario || '';
    document.getElementById('cfg-direccion').value = config.direccion || '';
    document.getElementById('cfg-color-primario').value = config.color_primario || '#22C55E';
    document.getElementById('cfg-color-secundario').value = config.color_secundario || '#0EA5E9';
    document.getElementById('cfg-logo-actual').value = config.logo_url || '';
}

// ==========================================
// CATEGORÍAS (SIN DUPLICADOS DE ORDEN)
// ==========================================
async function normalizarOrdenCategorias(listaOrdenada) {
    const actualizaciones = listaOrdenada.map((cat, index) => {
        const nuevoOrden = index + 1;
        if (cat.orden !== nuevoOrden) {
            return supabase.from('categorias').update({ orden: nuevoOrden }).eq('id', cat.id);
        }
        return null;
    }).filter(Boolean);

    if (actualizaciones.length > 0) {
        await Promise.all(actualizaciones);
    }
}

async function cargarCategorias() {
    const { data, error } = await supabase
        .from('categorias')
        .select('*')
        .order('orden', { ascending: true })
        .order('nombre', { ascending: true });

    if (error) {
        mostrarToast('Error cargando categorías', true);
        return;
    }

    categoriasCache = data || [];
    const inputOrden = document.getElementById('cat-orden');
    if (inputOrden && !estadoSucio.categorias) {
        inputOrden.value = categoriasCache.length + 1;
    }

    renderSelectCategorias();
    renderListaCategorias();
}

function renderSelectCategorias() {
    const select = document.getElementById('prod-categoria');
    const valorActual = select.value;
    select.innerHTML = '<option value="">Sin categoría</option>' +
        categoriasCache.map(c => `<option value="${c.id}">${c.nombre}</option>`).join('');
    const sigueExistiendo = categoriasCache.some(c => c.id === valorActual);
    select.value = sigueExistiendo ? valorActual : '';
}

function renderListaCategorias() {
    const lista = document.getElementById('admin-categories-list');
    if (categoriasCache.length === 0) {
        lista.innerHTML = '<p class="text-xs" style="color: var(--texto-secundario);">No hay categorías creadas.</p>';
        return;
    }

    lista.innerHTML = categoriasCache.map((cat, idx) => `
        <div class="p-3 rounded-xl border flex items-center justify-between gap-3"
             style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
            <div class="flex items-center gap-2.5">
                <div class="flex flex-col gap-0.5">
                    <button data-move-cat="${idx}" data-dir="-1" ${idx === 0 ? 'disabled' : ''}
                            class="p-0.5 rounded border disabled:opacity-25 hover:opacity-80"
                            style="border-color: var(--borde-suave);" title="Subir posición">
                        <i data-lucide="chevron-up" class="w-3.5 h-3.5"></i>
                    </button>
                    <button data-move-cat="${idx}" data-dir="1" ${idx === categoriasCache.length - 1 ? 'disabled' : ''}
                            class="p-0.5 rounded border disabled:opacity-25 hover:opacity-80"
                            style="border-color: var(--borde-suave);" title="Bajar posición">
                        <i data-lucide="chevron-down" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
                <div>
                    <p class="text-sm font-semibold">${cat.nombre}</p>
                    <p class="text-xs" style="color: var(--texto-secundario);">Posición: #${idx + 1} · ${cat.activa ? 'Visible' : 'Oculta'}</p>
                </div>
            </div>
            <div class="flex items-center gap-2">
                <button data-toggle-cat="${cat.id}" data-activa="${cat.activa}"
                        class="px-2.5 py-1.5 rounded-lg text-xs border hover:opacity-80"
                        style="border-color: var(--borde-suave);">
                    ${cat.activa ? 'Ocultar' : 'Activar'}
                </button>
                <button data-del-cat="${cat.id}" data-del-nombre="${cat.nombre}"
                        class="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10" title="Eliminar">
                    <i data-lucide="trash-2" class="w-4 h-4"></i>
                </button>
            </div>
        </div>
    `).join('');
    lucide.createIcons();
}

async function guardarCategoria() {
    const form = document.getElementById('category-form');
    if (!form.reportValidity()) return false;

    const nombre = document.getElementById('cat-nombre').value.trim();
    const ordenIngresado = parseInt(document.getElementById('cat-orden').value, 10) || (categoriasCache.length + 1);
    const posicion = Math.max(1, Math.min(ordenIngresado, categoriasCache.length + 1));

    const { data: creada, error } = await supabase
        .from('categorias')
        .insert([{ nombre, orden: posicion, activa: true }])
        .select()
        .single();

    if (error) {
        mostrarToast(error.message.includes('unique') ? 'Esa categoría ya existe' : 'Error creando categoría', true);
        return false;
    }

    const nuevoOrden = [...categoriasCache];
    nuevoOrden.splice(posicion - 1, 0, creada);
    await normalizarOrdenCategorias(nuevoOrden);

    form.reset();
    marcarSucio('categorias', false);
    mostrarToast(`Categoría "${nombre}" ubicada en posición #${posicion}`);
    await cargarCategorias();
    return true;
}

// ==========================================
// PRODUCTOS
// ==========================================
async function cargarProductos() {
    const { data, error } = await supabase
        .from('productos')
        .select('*')
        .order('destacado', { ascending: false })
        .order('created_at', { ascending: false });

    if (error) {
        mostrarToast('Error cargando productos', true);
        return;
    }

    productosCache = data || [];
    document.getElementById('prod-count-badge').textContent = `${productosCache.length} productos`;
    renderListaProductos();
}

function renderListaProductos() {
    const lista = document.getElementById('admin-products-list');
    if (productosCache.length === 0) {
        lista.innerHTML = '<p class="text-xs" style="color: var(--texto-secundario);">Aún no hay productos registrados.</p>';
        return;
    }

    lista.innerHTML = productosCache.map(prod => {
        const cat = categoriasCache.find(c => c.id === prod.categoria_id);
        const precioFmt = Number(prod.precio_usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const thumb = prod.imagen_url
            ? `<img src="${prod.imagen_url}" alt="${prod.nombre}" class="w-14 h-14 rounded-xl object-cover shrink-0 border" style="border-color: var(--borde-suave);">`
            : `<div class="w-14 h-14 rounded-xl shrink-0 border flex items-center justify-center text-[10px]" style="background-color: var(--bg-sutil); border-color: var(--borde-suave); color: var(--texto-secundario);">Sin foto</div>`;

        return `
            <div class="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                 style="background-color: var(--bg-principal); border-color: var(--borde-suave); opacity: ${prod.disponible ? '1' : '0.6'};">
                <div class="flex items-center gap-3 min-w-0">
                    ${thumb}
                    <div class="min-w-0">
                        <p class="font-bold text-sm truncate">
                            ${prod.destacado ? '<span class="mr-1" style="color: var(--color-primario);">★</span>' : ''}${prod.nombre}
                        </p>
                        <p class="text-xs" style="color: var(--texto-secundario);">
                            <strong style="color: var(--color-primario);">$${precioFmt}</strong>
                            · ${cat ? cat.nombre : '<span class="italic opacity-75">Sin categoría</span>'}
                            ${!prod.disponible ? ' · <span class="text-amber-500">Agotado</span>' : ''}
                        </p>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 self-end sm:self-center">
                    <button data-toggle-prod="${prod.id}" data-disp="${prod.disponible}"
                            class="px-2.5 py-1.5 rounded-lg text-xs border hover:opacity-80"
                            style="border-color: var(--borde-suave);">
                        ${prod.disponible ? 'Pausar' : 'Activar'}
                    </button>
                    <button data-edit-prod="${prod.id}" class="p-1.5 rounded-lg border hover:opacity-80" style="border-color: var(--borde-suave);" title="Editar">
                        <i data-lucide="pencil" class="w-4 h-4"></i>
                    </button>
                    <button data-del-prod="${prod.id}" data-del-nombre="${prod.nombre}" class="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10" title="Eliminar">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
    lucide.createIcons();
}

function resetearFormularioProducto() {
    document.getElementById('product-form').reset();
    document.getElementById('prod-id').value = '';
    document.getElementById('prod-img-actual').value = '';
    document.getElementById('prod-disponible').checked = true;
    document.getElementById('prod-form-title').textContent = 'Nuevo Producto';
    document.getElementById('btn-cancel-edit').classList.add('hidden');
    const preview = document.getElementById('prod-preview');
    preview.src = '';
    preview.classList.add('hidden');
    marcarSucio('productos', false);
}

function cargarProductoParaEditar(id) {
    const prod = productosCache.find(p => p.id === id);
    if (!prod) return;

    document.getElementById('prod-id').value = prod.id;
    document.getElementById('prod-nombre').value = prod.nombre;
    document.getElementById('prod-precio').value = prod.precio_usd;
    const existeCategoria = categoriasCache.some(c => c.id === prod.categoria_id);
    document.getElementById('prod-categoria').value = existeCategoria ? prod.categoria_id : '';
    document.getElementById('prod-descripcion').value = prod.descripcion || '';
    document.getElementById('prod-disponible').checked = prod.disponible !== false;
    document.getElementById('prod-destacado').checked = prod.destacado === true;
    document.getElementById('prod-img-actual').value = prod.imagen_url || '';
    document.getElementById('prod-imagen').value = '';

    const preview = document.getElementById('prod-preview');
    if (prod.imagen_url) {
        preview.src = prod.imagen_url;
        preview.classList.remove('hidden');
    } else {
        preview.classList.add('hidden');
    }

    document.getElementById('prod-form-title').textContent = 'Editar Producto';
    document.getElementById('btn-cancel-edit').classList.remove('hidden');
    marcarSucio('productos', false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function guardarProducto() {
    const form = document.getElementById('product-form');
    if (!form.reportValidity()) return false;

    const btn = document.getElementById('btn-save-product');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
        const id = document.getElementById('prod-id').value;
        const archivo = document.getElementById('prod-imagen').files[0];
        let imagenUrl = document.getElementById('prod-img-actual').value || null;

        if (archivo) {
            imagenUrl = await subirImagenStorage(archivo, 'productos');
        }

        const payload = {
            nombre: document.getElementById('prod-nombre').value.trim(),
            precio_usd: Number(document.getElementById('prod-precio').value),
            categoria_id: document.getElementById('prod-categoria').value || null,
            descripcion: document.getElementById('prod-descripcion').value.trim(),
            disponible: document.getElementById('prod-disponible').checked,
            destacado: document.getElementById('prod-destacado').checked,
            imagen_url: imagenUrl
        };

        const { error } = id
            ? await supabase.from('productos').update(payload).eq('id', id)
            : await supabase.from('productos').insert([payload]);

        if (error) throw error;

        mostrarToast(id ? 'Producto actualizado' : 'Producto creado');
        resetearFormularioProducto();
        await cargarProductos();
        return true;
    } catch (err) {
        mostrarToast(err.message || 'Error guardando producto', true);
        return false;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar Producto';
    }
}

// ==========================================
// CONFIGURACIÓN MARCA BLANCA
// ==========================================
async function guardarConfiguracion() {
    const form = document.getElementById('config-form');
    if (!form.reportValidity()) return false;

    const btn = document.getElementById('btn-save-config');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
        const archivoLogo = document.getElementById('cfg-logo-file').files[0];
        let logoUrl = document.getElementById('cfg-logo-actual').value || null;

        if (archivoLogo) {
            logoUrl = await subirImagenStorage(archivoLogo, 'logos');
        }

        const payload = {
            nombre_negocio: document.getElementById('cfg-nombre').value.trim(),
            whatsapp: document.getElementById('cfg-whatsapp').value.replace(/\D/g, ''),
            tasa_bcv: Number(document.getElementById('cfg-tasa').value),
            mostrar_bs: document.getElementById('cfg-mostrar-bs').checked,
            horario: document.getElementById('cfg-horario').value.trim(),
            direccion: document.getElementById('cfg-direccion').value.trim(),
            color_primario: document.getElementById('cfg-color-primario').value,
            color_secundario: document.getElementById('cfg-color-secundario').value,
            logo_url: logoUrl,
            updated_at: new Date().toISOString()
        };

        const { error } = await supabase.from('configuracion').update(payload).eq('id', 1);
        if (error) throw error;

        configCache = await cargarConfiguracionMarca();
        sincronizarHeaderYConfig(configCache);
        document.getElementById('cfg-logo-file').value = '';
        marcarSucio('config', false);
        mostrarToast('Configuración guardada y aplicada');
        return true;
    } catch (err) {
        mostrarToast(err.message || 'Error guardando configuración', true);
        return false;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar Configuración';
    }
}

// ==========================================
// CAMBIO DE PESTAÑA Y EVENTOS
// ==========================================
function cambiarTabVisual(nuevaTab) {
    tabActiva = nuevaTab;
    document.querySelectorAll('.tab-btn').forEach(b => {
        b.classList.toggle('activa', b.dataset.tab === nuevaTab);
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    document.getElementById(`panel-${nuevaTab}`).classList.remove('hidden');
}

document.addEventListener('DOMContentLoaded', async () => {
    lucide.createIcons();
    await cargarConfiguracionMarca();
    await verificarSesion();

    // Advertencia nativa si intenta cerrar o recargar el navegador con cambios sin guardar
    window.addEventListener('beforeunload', (e) => {
        if (hayCambiosPendientes()) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    // Detectar modificaciones en los tres formularios
    ['input', 'change'].forEach(evt => {
        document.getElementById('product-form').addEventListener(evt, () => marcarSucio('productos', true));
        document.getElementById('category-form').addEventListener(evt, () => marcarSucio('categorias', true));
        document.getElementById('config-form').addEventListener(evt, () => marcarSucio('config', true));
    });

    // Login
    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value.trim();
        const password = document.getElementById('login-password').value;
        const errBox = document.getElementById('login-error');
        const btn = document.getElementById('btn-login');

        errBox.classList.add('hidden');
        btn.disabled = true;
        btn.textContent = 'Verificando...';

        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        btn.disabled = false;
        btn.textContent = 'Entrar al Panel';

        if (error) {
            errBox.textContent = 'Credenciales inválidas. Revisa tu correo y contraseña.';
            errBox.classList.remove('hidden');
            return;
        }
        mostrarDashboard(data.user);
    });

    // Logout protegido
    document.getElementById('btn-logout').addEventListener('click', () => {
        protegerAccion(tabActiva, async () => {
            await supabase.auth.signOut();
            window.location.reload();
        });
    });

    // Pestañas protegidas
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const destino = btn.dataset.tab;
            if (destino === tabActiva) return;
            protegerAccion(tabActiva, () => cambiarTabVisual(destino));
        });
    });

    // Vista previa imagen producto
    document.getElementById('prod-imagen').addEventListener('change', (e) => {
        const file = e.target.files[0];
        const preview = document.getElementById('prod-preview');
        if (file) {
            preview.src = URL.createObjectURL(file);
            preview.classList.remove('hidden');
        }
    });

    // Cancelar edición protegido
    document.getElementById('btn-cancel-edit').addEventListener('click', () => {
        protegerAccion('productos', resetearFormularioProducto);
    });

    // Envío de formularios
    document.getElementById('product-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarProducto();
    });

    document.getElementById('category-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarCategoria();
    });

    document.getElementById('config-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarConfiguracion();
    });

    // Restablecer logo automático
    document.getElementById('btn-reset-logo').addEventListener('click', () => {
        document.getElementById('cfg-logo-actual').value = '';
        document.getElementById('cfg-logo-file').value = '';
        marcarSucio('config', true);
        mostrarToast('Logo restablecido. Recuerda guardar la configuración');
    });

    // Acciones en lista de productos
    document.getElementById('admin-products-list').addEventListener('click', async (e) => {
        const btnEdit = e.target.closest('[data-edit-prod]');
        const btnDel = e.target.closest('[data-del-prod]');
        const btnToggle = e.target.closest('[data-toggle-prod]');

        if (btnEdit) {
            const id = btnEdit.dataset.editProd;
            protegerAccion('productos', () => cargarProductoParaEditar(id));
        } else if (btnToggle) {
            const nuevoEstado = btnToggle.dataset.disp !== 'true';
            const { error } = await supabase
                .from('productos')
                .update({ disponible: nuevoEstado })
                .eq('id', btnToggle.dataset.toggleProd);
            if (!error) {
                mostrarToast(nuevoEstado ? 'Producto activado' : 'Producto pausado');
                await cargarProductos();
            }
        } else if (btnDel) {
            const id = btnDel.dataset.delProd;
            const nombre = btnDel.dataset.delNombre;
            confirmarEliminacion(
                '¿Eliminar producto?',
                `Vas a eliminar "${nombre}" del catálogo de forma permanente.`,
                async () => {
                    const { error } = await supabase.from('productos').delete().eq('id', id);
                    if (!error) {
                        mostrarToast('Producto eliminado');
                        await cargarProductos();
                    }
                }
            );
        }
    });

    // Acciones en lista de categorías (Mover ▲/▼, Ocultar, Eliminar)
    document.getElementById('admin-categories-list').addEventListener('click', async (e) => {
        const btnMove = e.target.closest('[data-move-cat]');
        const btnToggle = e.target.closest('[data-toggle-cat]');
        const btnDel = e.target.closest('[data-del-cat]');

        if (btnMove) {
            const idx = Number(btnMove.dataset.moveCat);
            const dir = Number(btnMove.dataset.dir);
            const destino = idx + dir;
            if (destino < 0 || destino >= categoriasCache.length) return;

            const nuevaLista = [...categoriasCache];
            [nuevaLista[idx], nuevaLista[destino]] = [nuevaLista[destino], nuevaLista[idx]];
            await normalizarOrdenCategorias(nuevaLista);
            mostrarToast('Orden actualizado');
            await cargarCategorias();
        } else if (btnToggle) {
            const nuevaActiva = btnToggle.dataset.activa !== 'true';
            const { error } = await supabase
                .from('categorias')
                .update({ activa: nuevaActiva })
                .eq('id', btnToggle.dataset.toggleCat);
            if (!error) {
                mostrarToast('Categoría actualizada');
                await cargarCategorias();
            }
        } else if (btnDel) {
            const id = btnDel.dataset.delCat;
            const nombre = btnDel.dataset.delNombre;
            confirmarEliminacion(
                '¿Eliminar categoría?',
                `Se eliminará "${nombre}". Los productos asignados pasarán a quedar "Sin categoría".`,
                async () => {
                    const { error } = await supabase.from('categorias').delete().eq('id', id);
                    if (!error) {
                        const restantes = categoriasCache.filter(c => c.id !== id);
                        await normalizarOrdenCategorias(restantes);
                        await cargarCategorias();
                        await cargarProductos();
                        mostrarToast('Categoría eliminada');
                    }
                }
            );
        }
    });
});