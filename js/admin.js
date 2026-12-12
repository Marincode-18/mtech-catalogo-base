// js/admin.js
import { supabase } from './supabaseClient.js';
import { cargarConfiguracionMarca, obtenerTasaBCV, generarResumenHorario, obtenerSimboloMoneda } from './theme.js';

let categoriasCache = [];
let productosCache = [];
let anunciosCache = [];
let configCache = null;
let tabActiva = 'productos';
let horarioModoActual = 'texto';
let esSuperadmin = false;

// Lista en memoria de fotos/videos del producto en edición: [{ type: 'image'|'video', url, file? }]
let multimediaProducto = [];

const DIAS_CONFIG = [
    { key: '1', nombre: 'Lunes' },
    { key: '2', nombre: 'Martes' },
    { key: '3', nombre: 'Miércoles' },
    { key: '4', nombre: 'Jueves' },
    { key: '5', nombre: 'Viernes' },
    { key: '6', nombre: 'Sábado' },
    { key: '0', nombre: 'Domingo' }
];

const HORARIO_DEFAULT = {
    '1': { abierto: true, abre: '08:00', cierra: '18:00' },
    '2': { abierto: true, abre: '08:00', cierra: '18:00' },
    '3': { abierto: true, abre: '08:00', cierra: '18:00' },
    '4': { abierto: true, abre: '08:00', cierra: '18:00' },
    '5': { abierto: true, abre: '08:00', cierra: '18:00' },
    '6': { abierto: true, abre: '08:00', cierra: '18:00' },
    '0': { abierto: false, abre: '09:00', cierra: '14:00' }
};

const estadoSucio = {
    productos: false,
    categorias: false,
    anuncios: false,
    config: false
};

function hayCambiosPendientes() {
    return Object.values(estadoSucio).some(Boolean);
}

function actualizarIndicadorCambios() {
    document.getElementById('unsaved-indicator')?.classList.toggle('hidden', !hayCambiosPendientes());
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
    setTimeout(() => toast.remove(), 2800);
}

// ==========================================
// COMPRESIÓN AUTOMÁTICA A WEBP + STORAGE
// ==========================================
async function comprimirImagenWebP(archivo, maxDimension = 1080, calidad = 0.82) {
    return new Promise((resolve) => {
        const img = new Image();
        const urlTemp = URL.createObjectURL(archivo);

        img.onload = () => {
            URL.revokeObjectURL(urlTemp);
            let { width, height } = img;
            if (width > maxDimension || height > maxDimension) {
                const ratio = Math.min(maxDimension / width, maxDimension / height);
                width = Math.round(width * ratio);
                height = Math.round(height * ratio);
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob(
                (blob) => resolve(blob || archivo),
                'image/webp',
                calidad
            );
        };

        img.onerror = () => {
            URL.revokeObjectURL(urlTemp);
            resolve(archivo);
        };

        img.src = urlTemp;
    });
}

async function subirArchivoStorage(archivo, carpeta = 'productos', maxDimension = 1080) {
    if (!archivo) return null;

    const esVideo = archivo.type.startsWith('video/');
    if (esVideo) {
        if (archivo.size > 15 * 1024 * 1024) {
            throw new Error(`El video "${archivo.name}" supera los 15 MB permitidos.`);
        }
        const ext = archivo.name.split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
        const ruta = `${carpeta}/videos/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

        const { error } = await supabase.storage
            .from('imagenes')
            .upload(ruta, archivo, { upsert: true, contentType: archivo.type });
        if (error) throw error;

        const { data } = supabase.storage.from('imagenes').getPublicUrl(ruta);
        return { type: 'video', url: data.publicUrl };
    }

    const blobOptimizado = await comprimirImagenWebP(archivo, maxDimension);
    const esWebp = blobOptimizado.type === 'image/webp';
    const ext = esWebp ? 'webp' : (archivo.name.split('.').pop().toLowerCase() || 'jpg');
    const ruta = `${carpeta}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

    const { error } = await supabase.storage
        .from('imagenes')
        .upload(ruta, blobOptimizado, { upsert: true, contentType: blobOptimizado.type || 'image/jpeg' });
    if (error) throw error;

    const { data } = supabase.storage.from('imagenes').getPublicUrl(ruta);
    return { type: 'image', url: data.publicUrl };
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
    } else if (tab === 'anuncios') {
        resetearFormularioAnuncio();
    } else if (tab === 'config') {
        sincronizarHeaderYConfig(configCache);
        const inputLogo = document.getElementById('cfg-logo-file');
        if (inputLogo) inputLogo.value = '';
        marcarSucio('config', false);
    }
}

async function guardarPorTab(tab) {
    if (tab === 'productos') return await guardarProducto();
    if (tab === 'categorias') return await guardarCategoria();
    if (tab === 'anuncios') return await guardarAnuncio();
    if (tab === 'config') return await guardarConfiguracion();
    return true;
}

// ==========================================
// AUTENTICACIÓN, ROLES Y QR
// ==========================================
async function cargarRolUsuario(userId) {
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', userId)
            .single();

        if (error) return false;
        return data?.role === 'superadmin';
    } catch {
        return false;
    }
}

function aplicarPermisosRol() {
    document.getElementById('superadmin-brand-section')?.classList.toggle('hidden', !esSuperadmin);
    document.getElementById('admin-role-badge')?.classList.toggle('hidden', !esSuperadmin);
}

async function verificarSesion() {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        await mostrarDashboard(session.user);
    } else {
        document.getElementById('login-section').classList.remove('hidden');
        document.getElementById('admin-section').classList.add('hidden');
    }
}

function generarCodigoQR() {
    const contenedor = document.getElementById('qr-container');
    const urlLabel = document.getElementById('qr-url-label');
    if (!contenedor || !window.QRCode) return;

    const urlTienda = new URL('index.html', window.location.href).href.replace(/index\.html$/, '');
    contenedor.innerHTML = '';
    new window.QRCode(contenedor, {
        text: urlTienda,
        width: 190,
        height: 190,
        colorDark: '#09090B',
        colorLight: '#FFFFFF'
    });

    const esLocal = ['127.0.0.1', 'localhost'].includes(window.location.hostname);
    if (urlLabel) {
        urlLabel.textContent = esLocal
            ? `${urlTienda} (Vista local — en Vercel usará tu dominio real automáticamente)`
            : urlTienda;
    }
}

async function mostrarDashboard(user) {
    document.getElementById('login-section').classList.add('hidden');
    document.getElementById('admin-section').classList.remove('hidden');
    document.getElementById('admin-user-email').textContent = user.email;

    esSuperadmin = await cargarRolUsuario(user.id);
    aplicarPermisosRol();

    configCache = await cargarConfiguracionMarca();
    anunciosCache = Array.isArray(configCache?.anuncios) ? [...configCache.anuncios] : [];

    sincronizarHeaderYConfig(configCache);
    renderListaAnuncios();
    generarCodigoQR();
    await cargarCategorias();
    await cargarProductos();
    lucide.createIcons();
}

// ==========================================
// CONSTRUCTOR VISUAL DE HORARIOS
// ==========================================
function construirFilasHorario(datos = HORARIO_DEFAULT) {
    const contenedor = document.getElementById('horario-dias-container');
    if (!contenedor) return;

    contenedor.innerHTML = DIAS_CONFIG.map(d => {
        const cfg = datos[d.key] || HORARIO_DEFAULT[d.key];
        return `
            <div class="grid grid-cols-12 items-center gap-2 p-2 rounded-xl border text-xs"
                 style="background-color: var(--bg-principal); border-color: var(--borde-suave);">
                <label class="col-span-4 sm:col-span-3 flex items-center gap-2 cursor-pointer font-medium">
                    <input type="checkbox" data-dia-abierto="${d.key}" ${cfg.abierto ? 'checked' : ''} class="accent-emerald-500 w-4 h-4">
                    <span>${d.nombre}</span>
                </label>
                <div class="col-span-8 sm:col-span-9 flex items-center gap-2">
                    <input type="time" data-dia-abre="${d.key}" value="${cfg.abre || '08:00'}" ${!cfg.abierto ? 'disabled' : ''}
                           class="input-theme flex-1 px-2 py-1 rounded-lg text-xs disabled:opacity-40">
                    <span style="color: var(--texto-secundario);">a</span>
                    <input type="time" data-dia-cierra="${d.key}" value="${cfg.cierra || '18:00'}" ${!cfg.abierto ? 'disabled' : ''}
                           class="input-theme flex-1 px-2 py-1 rounded-lg text-xs disabled:opacity-40">
                </div>
            </div>
        `;
    }).join('');

    actualizarResumenHorarioUI();
}

function leerHorarioEstructuradoUI() {
    const resultado = {};
    DIAS_CONFIG.forEach(d => {
        const abierto = document.querySelector(`[data-dia-abierto="${d.key}"]`)?.checked ?? false;
        const abre = document.querySelector(`[data-dia-abre="${d.key}"]`)?.value || '08:00';
        const cierra = document.querySelector(`[data-dia-cierra="${d.key}"]`)?.value || '18:00';
        resultado[d.key] = { abierto, abre, cierra };
    });
    return resultado;
}

function actualizarResumenHorarioUI() {
    const elResumen = document.getElementById('horario-preview-resumen');
    if (!elResumen) return;
    const resumen = generarResumenHorario(leerHorarioEstructuradoUI());
    elResumen.textContent = resumen ? `Resumen: ${resumen}` : 'Todos los días marcados como cerrados.';
}

function aplicarModoHorarioUI(modo) {
    horarioModoActual = modo === 'estructurado' ? 'estructurado' : 'texto';
    document.getElementById('horario-texto-wrap')?.classList.toggle('hidden', horarioModoActual === 'estructurado');
    document.getElementById('horario-estructurado-wrap')?.classList.toggle('hidden', horarioModoActual !== 'estructurado');

    document.querySelectorAll('.btn-horario-modo').forEach(btn => {
        const activo = btn.dataset.horarioModo === horarioModoActual;
        btn.style.backgroundColor = activo ? 'var(--color-primario)' : 'var(--bg-principal)';
        btn.style.color = activo ? '#09090B' : 'var(--texto-secundario)';
        btn.style.borderColor = activo ? 'transparent' : 'var(--borde-suave)';
    });
}

function aplicarPresetHorario(preset) {
    const nuevo = {};
    DIAS_CONFIG.forEach(d => {
        if (preset === 'lun-vie') {
            nuevo[d.key] = { abierto: ['1', '2', '3', '4', '5'].includes(d.key), abre: '08:00', cierra: '17:00' };
        } else if (preset === 'lun-sab') {
            nuevo[d.key] = { abierto: d.key !== '0', abre: '08:00', cierra: '18:00' };
        } else {
            nuevo[d.key] = { abierto: true, abre: '09:00', cierra: '19:00' };
        }
    });
    construirFilasHorario(nuevo);
    marcarSucio('config', true);
}

// ==========================================
// SINCRONIZACIÓN CONFIG + TASA BCV
// ==========================================
async function actualizarVistaTasaBCV(moneda, forzar = false) {
    const badge = document.getElementById('cfg-bcv-live');
    if (!badge) return;
    badge.textContent = 'Consultando BCV...';

    const res = await obtenerTasaBCV(moneda, forzar);
    if (res?.tasa) {
        const fmt = res.tasa.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        badge.textContent = `BCV ${moneda === 'EUR' ? '€' : '$'} hoy: Bs ${fmt}`;
        if (forzar) {
            document.getElementById('cfg-tasa').value = res.tasa.toFixed(2);
            mostrarToast(`Tasa BCV ${moneda} actualizada: Bs ${fmt}`);
        }
    } else {
        badge.textContent = 'API BCV sin respuesta (usará respaldo manual)';
    }
}

function actualizarEtiquetasMoneda(moneda) {
    const sym = obtenerSimboloMoneda(moneda);
    const lblTasa = document.getElementById('label-cfg-tasa');
    const lblProd = document.getElementById('label-prod-precio');
    if (lblTasa) lblTasa.textContent = `Tasa manual / respaldo (Bs por 1 ${sym}) *`;
    if (lblProd) lblProd.textContent = `Precio ${moneda} (${sym}) *`;
}

function sincronizarHeaderYConfig(config) {
    if (!config) return;
    document.getElementById('admin-store-title').textContent = config.nombre_negocio || 'Panel Admin';
    const logoHeader = document.getElementById('admin-header-logo');
    const logoLogin = document.getElementById('store-logo');
    if (logoHeader && logoLogin) logoHeader.src = logoLogin.src;

    const moneda = config.moneda === 'EUR' ? 'EUR' : 'USD';
    document.getElementById('cfg-whatsapp').value = config.whatsapp || '';
    document.getElementById('cfg-direccion').value = config.direccion || '';
    document.getElementById('cfg-moneda').value = moneda;
    document.getElementById('cfg-tasa').value = config.tasa_manual || config.tasa_bcv || 50;
    document.getElementById('cfg-tasa-auto').checked = config.tasa_automatica !== false;
    document.getElementById('cfg-mostrar-bs').checked = config.mostrar_bs !== false;
    document.getElementById('cfg-horario').value = config.horario || '';

    // Campos exclusivos de Superadmin
    const inputNombre = document.getElementById('cfg-nombre');
    const inputColor = document.getElementById('cfg-color-primario');
    const inputLogoActual = document.getElementById('cfg-logo-actual');
    if (inputNombre) inputNombre.value = config.nombre_negocio || '';
    if (inputColor) inputColor.value = config.color_primario || '#22C55E';
    if (inputLogoActual) inputLogoActual.value = config.logo_url || '';

    actualizarEtiquetasMoneda(moneda);
    actualizarVistaTasaBCV(moneda);
    construirFilasHorario(config.horario_estructurado || HORARIO_DEFAULT);
    aplicarModoHorarioUI(config.horario_modo || 'texto');
}

// ==========================================
// CATEGORÍAS
// ==========================================
async function normalizarOrdenCategorias(listaOrdenada) {
    const actualizaciones = listaOrdenada.map((cat, index) => {
        const nuevoOrden = index + 1;
        if (cat.orden !== nuevoOrden) {
            return supabase.from('categorias').update({ orden: nuevoOrden }).eq('id', cat.id);
        }
        return null;
    }).filter(Boolean);

    if (actualizaciones.length > 0) await Promise.all(actualizaciones);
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
// ESPECIFICACIONES / DETALLES DEL PRODUCTO
// ==========================================
function leerDetallesUI() {
    const texto = document.getElementById('prod-detalles-texto')?.value || '';
    return texto
        .split('\n')
        .map(linea => linea.trim().replace(/^[-•*]\s*/, ''))
        .filter(Boolean)
        .map(linea => {
            const idx = linea.indexOf(':');
            if (idx > 0 && idx <= 40 && !/^https?:\/\//i.test(linea)) {
                const etiqueta = linea.slice(0, idx).trim();
                const valor = linea.slice(idx + 1).trim();
                if (etiqueta && valor) return { etiqueta, valor };
            }
            return { etiqueta: '', valor: linea };
        });
}

function cargarDetallesEnUI(detalles) {
    const textarea = document.getElementById('prod-detalles-texto');
    if (!textarea) return;
    if (!Array.isArray(detalles) || detalles.length === 0) {
        textarea.value = '';
        return;
    }
    textarea.value = detalles
        .filter(d => d && (d.etiqueta || d.valor))
        .map(d => (d.etiqueta ? `${d.etiqueta}: ${d.valor}` : d.valor))
        .join('\n');
}

function limpiarDetallesUI() {
    const textarea = document.getElementById('prod-detalles-texto');
    if (textarea) textarea.value = '';
}

// ==========================================
// MULTIMEDIA EN FORMULARIO DE PRODUCTO
// ==========================================
function renderMultimediaPreview() {
    const grid = document.getElementById('prod-media-preview-list');
    if (!grid) return;

    if (multimediaProducto.length === 0) {
        grid.innerHTML = '';
        return;
    }

    grid.innerHTML = multimediaProducto.map((item, idx) => {
        const visual = item.type === 'video'
            ? `<video src="${item.url}" muted class="w-full h-20 object-cover rounded-lg bg-black"></video>
               <span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-bold">VIDEO</span>`
            : `<img src="${item.url}" alt="Media ${idx + 1}" class="w-full h-20 object-cover rounded-lg">`;

        const badgePortada = idx === 0
            ? `<span class="absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold text-zinc-950" style="background-color: var(--color-primario);">Portada</span>`
            : `<button type="button" data-media-primary="${idx}" title="Poner como portada"
                       class="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-white text-[9px] hover:bg-black">★</button>`;

        return `
            <div class="relative rounded-lg overflow-hidden border" style="border-color: var(--borde-suave);">
                ${visual}
                ${badgePortada}
                <button type="button" data-media-remove="${idx}" title="Quitar"
                        class="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center hover:bg-red-700">×</button>
            </div>
        `;
    }).join('');
}

function agregarArchivosMultimedia(fileList) {
    const archivos = Array.from(fileList || []);
    if (archivos.length === 0) return;

    for (const file of archivos) {
        const esVideo = file.type.startsWith('video/');
        const esImagen = file.type.startsWith('image/');
        if (!esVideo && !esImagen) {
            mostrarToast(`Formato no soportado: ${file.name}`, true);
            continue;
        }
        if (esVideo && file.size > 15 * 1024 * 1024) {
            mostrarToast(`"${file.name}" supera los 15 MB.`, true);
            continue;
        }
        multimediaProducto.push({
            type: esVideo ? 'video' : 'image',
            url: URL.createObjectURL(file),
            file
        });
    }

    marcarSucio('productos', true);
    renderMultimediaPreview();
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

    const simbolo = configCache?.simbolo_moneda || '$';

    lista.innerHTML = productosCache.map(prod => {
        const cat = categoriasCache.find(c => c.id === prod.categoria_id);
        const precioFmt = Number(prod.precio_usd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const totalMedios = Array.isArray(prod.multimedia) ? prod.multimedia.length : (prod.imagen_url ? 1 : 0);
        const totalDetalles = Array.isArray(prod.detalles) ? prod.detalles.length : 0;
        const primeraFoto = (Array.isArray(prod.multimedia) && prod.multimedia.find(m => m.type === 'image')?.url) || prod.imagen_url;

        const thumb = primeraFoto
            ? `<img src="${primeraFoto}" alt="${prod.nombre}" class="w-14 h-14 rounded-xl object-cover shrink-0 border" style="border-color: var(--borde-suave);">`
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
                            <strong style="color: var(--color-primario);">${simbolo}${precioFmt}</strong>
                            · ${cat ? cat.nombre : '<span class="italic opacity-75">Sin categoría</span>'}
                            ${totalMedios > 1 ? ` · ${totalMedios} archivos` : ''}
                            ${totalDetalles > 0 ? ` · ${totalDetalles} ${totalDetalles === 1 ? 'detalle' : 'detalles'}` : ''}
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
    document.getElementById('prod-disponible').checked = true;
    document.getElementById('prod-form-title').textContent = 'Nuevo Producto';
    document.getElementById('btn-cancel-edit').classList.add('hidden');
    multimediaProducto = [];
    renderMultimediaPreview();
    limpiarDetallesUI();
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

    cargarDetallesEnUI(prod.detalles);

    if (Array.isArray(prod.multimedia) && prod.multimedia.length > 0) {
        multimediaProducto = prod.multimedia.map(m => ({ type: m.type || 'image', url: m.url }));
    } else if (prod.imagen_url) {
        multimediaProducto = [{ type: 'image', url: prod.imagen_url }];
    } else {
        multimediaProducto = [];
    }

    renderMultimediaPreview();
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
    btn.textContent = 'Subiendo y guardando...';

    try {
        const id = document.getElementById('prod-id').value;
        const multimediaFinal = [];

        for (const item of multimediaProducto) {
            if (item.file) {
                const subido = await subirArchivoStorage(item.file, 'productos', 1080);
                if (subido) multimediaFinal.push(subido);
            } else {
                multimediaFinal.push({ type: item.type, url: item.url });
            }
        }

        const imagenPrincipal = multimediaFinal.find(m => m.type === 'image')?.url || null;

        const payload = {
            nombre: document.getElementById('prod-nombre').value.trim(),
            precio_usd: Number(document.getElementById('prod-precio').value),
            categoria_id: document.getElementById('prod-categoria').value || null,
            descripcion: document.getElementById('prod-descripcion').value.trim(),
            disponible: document.getElementById('prod-disponible').checked,
            destacado: document.getElementById('prod-destacado').checked,
            imagen_url: imagenPrincipal,
            multimedia: multimediaFinal,
            detalles: leerDetallesUI()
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
// ANUNCIOS / BANNERS (MÓVIL Y PC SEPARADOS)
// ==========================================
async function persistirAnuncios() {
    const { error } = await supabase
        .from('configuracion')
        .update({ anuncios: anunciosCache, updated_at: new Date().toISOString() })
        .eq('id', 1);

    if (error) throw error;
    if (configCache) configCache.anuncios = [...anunciosCache];
    renderListaAnuncios();
}

function actualizarGuiaTamanoAnuncio() {
    const dispositivo = document.getElementById('ad-dispositivo')?.value || 'movil';
    const wrapPos = document.getElementById('ad-posicion-wrap');
    const guia = document.getElementById('ad-size-guide');

    wrapPos?.classList.toggle('hidden', dispositivo !== 'pc');

    if (!guia) return;
    if (dispositivo === 'movil') {
        guia.innerHTML = `
            <strong style="color: var(--texto-principal);">Sugerencia para Móvil (Horizontal):</strong><br>
            • Recomendado: <strong>1080 × 400 px</strong> (cubre todo el ancho superior)<br>
            • Mínimo: 720 × 240 px · Máximo: 1600 × 600 px
        `;
    } else {
        guia.innerHTML = `
            <strong style="color: var(--texto-principal);">Sugerencia para PC (Vertical):</strong><br>
            • Recomendado: <strong>450 × 800 px</strong> (cubre el lateral de arriba a abajo)<br>
            • Mínimo: 240 × 480 px · Máximo: 800 × 1440 px
        `;
    }
}

function validarDimensionesAnuncio(archivo) {
    const warn = document.getElementById('ad-dimension-warning');
    if (!warn) return;
    warn.classList.add('hidden');
    warn.textContent = '';
    if (!archivo) return;

    const dispositivo = document.getElementById('ad-dispositivo')?.value || 'movil';
    const img = new Image();
    const tempUrl = URL.createObjectURL(archivo);

    img.onload = () => {
        URL.revokeObjectURL(tempUrl);
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        let aviso = '';

        if (dispositivo === 'movil') {
            if (h > w) {
                aviso = `Aviso: esta imagen es vertical (${w}×${h} px). Para Móvil se recomienda horizontal (ej. 1080×400 px); puedes subirla igual, pero se recortará.`;
            } else if (w < 720 || h < 240) {
                aviso = `Aviso: imagen pequeña (${w}×${h} px). Mínimo sugerido para Móvil: 720×240 px.`;
            }
        } else {
            if (w > h) {
                aviso = `Aviso: esta imagen es horizontal (${w}×${h} px). Para PC lateral se recomienda vertical (ej. 450×800 px); puedes subirla igual, pero se recortará.`;
            } else if (w < 240 || h < 480) {
                aviso = `Aviso: imagen pequeña (${w}×${h} px). Mínimo sugerido para PC: 240×480 px.`;
            }
        }

        if (aviso) {
            warn.textContent = aviso;
            warn.classList.remove('hidden');
        }
    };
    img.src = tempUrl;
}

function resetearFormularioAnuncio() {
    document.getElementById('ad-form').reset();
    document.getElementById('ad-color').value = '#FACC15';
    const preview = document.getElementById('ad-preview');
    preview.src = '';
    preview.classList.add('hidden');
    document.getElementById('ad-dimension-warning')?.classList.add('hidden');
    actualizarGuiaTamanoAnuncio();
    marcarSucio('anuncios', false);
}

function renderListaAnuncios() {
    const lista = document.getElementById('admin-ads-list');
    if (!lista) return;

    if (anunciosCache.length === 0) {
        lista.innerHTML = '<p class="text-xs" style="color: var(--texto-secundario);">No hay anuncios registrados.</p>';
        return;
    }

    lista.innerHTML = anunciosCache.map(ad => {
        const esMovil = ad.dispositivo === 'movil';
        const etiquetaPos = esMovil
            ? 'Móvil · Banner superior'
            : (ad.posicion === 'der' ? 'PC · Columna Derecha' : 'PC · Columna Izquierda');

        const thumb = ad.imagen_url
            ? `<img src="${ad.imagen_url}" alt="Banner" class="${esMovil ? 'w-20 h-10' : 'w-11 h-16'} rounded-lg object-cover shrink-0 border" style="border-color: var(--borde-suave);">`
            : `<div class="w-12 h-12 rounded-lg shrink-0 border flex items-center justify-center text-[10px] font-bold" style="border-color: ${ad.color || 'var(--borde-suave)'}; color: ${ad.color || 'var(--texto-secundario)'};">TEXTO</div>`;

        return `
            <div class="p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                 style="background-color: var(--bg-principal); border-color: var(--borde-suave); opacity: ${ad.activo !== false ? '1' : '0.55'};">
                <div class="flex items-center gap-3 min-w-0">
                    ${thumb}
                    <div class="min-w-0">
                        <p class="font-bold text-sm truncate">${ad.titulo || (esMovil ? 'Banner Móvil' : 'Banner PC')}</p>
                        <p class="text-xs" style="color: var(--texto-secundario);">${etiquetaPos} · ${ad.activo !== false ? 'Activo' : 'Oculto'}</p>
                    </div>
                </div>
                <div class="flex items-center gap-1.5 self-end sm:self-center">
                    ${!esMovil ? `
                        <button data-swap-ad="${ad.id}" class="px-2.5 py-1.5 rounded-lg text-xs border hover:opacity-80"
                                style="border-color: var(--borde-suave);" title="Cambiar columna PC">
                            Cambiar lado
                        </button>
                    ` : ''}
                    <button data-toggle-ad="${ad.id}" class="px-2.5 py-1.5 rounded-lg text-xs border hover:opacity-80"
                            style="border-color: var(--borde-suave);">
                        ${ad.activo !== false ? 'Ocultar' : 'Activar'}
                    </button>
                    <button data-del-ad="${ad.id}" class="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10" title="Eliminar">
                        <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');
    lucide.createIcons();
}

async function guardarAnuncio() {
    const archivo = document.getElementById('ad-imagen').files[0];
    const titulo = document.getElementById('ad-titulo').value.trim();
    const subtitulo = document.getElementById('ad-subtitulo').value.trim();
    const dispositivo = document.getElementById('ad-dispositivo').value;

    if (!archivo && !titulo) {
        mostrarToast('Sube una imagen de banner o escribe al menos un título', true);
        return false;
    }

    const btn = document.getElementById('btn-save-ad');
    btn.disabled = true;
    btn.textContent = 'Guardando banner...';

    try {
        let imagenUrl = '';
        if (archivo) {
            const subido = await subirArchivoStorage(archivo, 'anuncios', 1400);
            imagenUrl = subido?.url || '';
        }

        const nuevoAnuncio = {
            id: `ad_${Date.now()}`,
            dispositivo,
            posicion: dispositivo === 'pc' ? document.getElementById('ad-posicion').value : 'top',
            etiqueta: document.getElementById('ad-etiqueta').value.trim(),
            titulo,
            subtitulo,
            color: document.getElementById('ad-color').value,
            imagen_url: imagenUrl,
            enlace: document.getElementById('ad-enlace').value.trim(),
            activo: true
        };

        anunciosCache.push(nuevoAnuncio);
        await persistirAnuncios();
        resetearFormularioAnuncio();
        mostrarToast('Anuncio agregado al catálogo');
        return true;
    } catch (err) {
        mostrarToast(err.message || 'Error guardando anuncio', true);
        return false;
    } finally {
        btn.disabled = false;
        btn.textContent = 'Agregar Anuncio';
    }
}

// ==========================================
// GUARDAR CONFIGURACIÓN (PROTEGIDA POR ROL)
// ==========================================
async function guardarConfiguracion() {
    const form = document.getElementById('config-form');
    if (!form.reportValidity()) return false;

    if (esSuperadmin) {
        const nombreVal = document.getElementById('cfg-nombre')?.value.trim();
        if (!nombreVal) {
            mostrarToast('El nombre del negocio no puede quedar vacío', true);
            return false;
        }
    }

    const btn = document.getElementById('btn-save-config');
    btn.disabled = true;
    btn.textContent = 'Guardando...';

    try {
        const horarioEstructurado = leerHorarioEstructuradoUI();
        const horarioTexto = horarioModoActual === 'estructurado'
            ? generarResumenHorario(horarioEstructurado)
            : document.getElementById('cfg-horario').value.trim();

        const payload = {
            whatsapp: document.getElementById('cfg-whatsapp').value.replace(/\D/g, ''),
            direccion: document.getElementById('cfg-direccion').value.trim(),
            moneda: document.getElementById('cfg-moneda').value,
            tasa_bcv: Number(document.getElementById('cfg-tasa').value),
            tasa_automatica: document.getElementById('cfg-tasa-auto').checked,
            mostrar_bs: document.getElementById('cfg-mostrar-bs').checked,
            horario_modo: horarioModoActual,
            horario_estructurado: horarioEstructurado,
            horario: horarioTexto,
            updated_at: new Date().toISOString()
        };

        // Solo el Superadmin (M TECH) puede modificar nombre, color y logo
        if (esSuperadmin) {
            const archivoLogo = document.getElementById('cfg-logo-file')?.files[0];
            let logoUrl = document.getElementById('cfg-logo-actual')?.value || null;

            if (archivoLogo) {
                const subido = await subirArchivoStorage(archivoLogo, 'logos', 512);
                logoUrl = subido?.url || logoUrl;
            }

            payload.nombre_negocio = document.getElementById('cfg-nombre').value.trim();
            payload.color_primario = document.getElementById('cfg-color-primario').value;
            payload.logo_url = logoUrl;
        }

        const { error } = await supabase.from('configuracion').update(payload).eq('id', 1);
        if (error) throw error;

        configCache = await cargarConfiguracionMarca();
        sincronizarHeaderYConfig(configCache);
        renderListaProductos();
        const inputLogo = document.getElementById('cfg-logo-file');
        if (inputLogo) inputLogo.value = '';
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
    actualizarGuiaTamanoAnuncio();
    await cargarConfiguracionMarca();
    await verificarSesion();

    // Ojito SVG para ver/ocultar contraseña en login
    document.getElementById('btn-toggle-password')?.addEventListener('click', () => {
        const input = document.getElementById('login-password');
        const esPassword = input.type === 'password';
        input.type = esPassword ? 'text' : 'password';
        document.getElementById('icon-eye-open')?.classList.toggle('hidden', esPassword);
        document.getElementById('icon-eye-closed')?.classList.toggle('hidden', !esPassword);
    });

    window.addEventListener('beforeunload', (e) => {
        if (hayCambiosPendientes()) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    // Rastreo de cambios sin guardar
    ['input', 'change'].forEach(evt => {
        document.getElementById('product-form').addEventListener(evt, () => marcarSucio('productos', true));
        document.getElementById('category-form').addEventListener(evt, () => marcarSucio('categorias', true));
        document.getElementById('ad-form').addEventListener(evt, () => marcarSucio('anuncios', true));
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
        await mostrarDashboard(data.user);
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

    // Botones de multimedia (Subir fotos/videos y Tomar foto)
    document.getElementById('btn-pick-media').addEventListener('click', () => {
        document.getElementById('prod-media-files').click();
    });

    document.getElementById('btn-take-photo').addEventListener('click', () => {
        document.getElementById('prod-camera-file').click();
    });

    document.getElementById('prod-media-files').addEventListener('change', (e) => {
        agregarArchivosMultimedia(e.target.files);
        e.target.value = '';
    });

    document.getElementById('prod-camera-file').addEventListener('change', (e) => {
        agregarArchivosMultimedia(e.target.files);
        e.target.value = '';
    });

    // Quitar o elegir portada en la galería del producto
    document.getElementById('prod-media-preview-list').addEventListener('click', (e) => {
        const btnRemove = e.target.closest('[data-media-remove]');
        const btnPrimary = e.target.closest('[data-media-primary]');

        if (btnRemove) {
            const idx = Number(btnRemove.dataset.mediaRemove);
            multimediaProducto.splice(idx, 1);
            marcarSucio('productos', true);
            renderMultimediaPreview();
        } else if (btnPrimary) {
            const idx = Number(btnPrimary.dataset.mediaPrimary);
            const [elegido] = multimediaProducto.splice(idx, 1);
            multimediaProducto.unshift(elegido);
            marcarSucio('productos', true);
            renderMultimediaPreview();
        }
    });

    document.getElementById('btn-cancel-edit').addEventListener('click', () => {
        protegerAccion('productos', resetearFormularioProducto);
    });

    // Selector Móvil/PC y vista previa + validación de dimensiones en anuncios
    document.getElementById('ad-dispositivo')?.addEventListener('change', () => {
        actualizarGuiaTamanoAnuncio();
        const file = document.getElementById('ad-imagen')?.files?.[0];
        if (file) validarDimensionesAnuncio(file);
    });

    document.getElementById('ad-imagen').addEventListener('change', (e) => {
        const file = e.target.files[0];
        const preview = document.getElementById('ad-preview');
        if (file) {
            preview.src = URL.createObjectURL(file);
            preview.classList.remove('hidden');
            validarDimensionesAnuncio(file);
        }
    });

    // Selector de moneda y actualización manual BCV
    document.getElementById('cfg-moneda').addEventListener('change', (e) => {
        actualizarEtiquetasMoneda(e.target.value);
        actualizarVistaTasaBCV(e.target.value);
    });

    document.getElementById('btn-refresh-bcv').addEventListener('click', () => {
        const moneda = document.getElementById('cfg-moneda').value;
        actualizarVistaTasaBCV(moneda, true);
    });

    // Selector modo horario y presets
    document.querySelectorAll('.btn-horario-modo').forEach(btn => {
        btn.addEventListener('click', () => {
            aplicarModoHorarioUI(btn.dataset.horarioModo);
            marcarSucio('config', true);
        });
    });

    document.querySelectorAll('[data-preset-horario]').forEach(btn => {
        btn.addEventListener('click', () => aplicarPresetHorario(btn.dataset.presetHorario));
    });

    document.getElementById('horario-dias-container').addEventListener('change', (e) => {
        const chk = e.target.closest('[data-dia-abierto]');
        if (chk) {
            const dia = chk.dataset.diaAbierto;
            const abre = document.querySelector(`[data-dia-abre="${dia}"]`);
            const cierra = document.querySelector(`[data-dia-cierra="${dia}"]`);
            if (abre) abre.disabled = !chk.checked;
            if (cierra) cierra.disabled = !chk.checked;
        }
        actualizarResumenHorarioUI();
    });

    // Descargar QR en PNG
    document.getElementById('btn-download-qr').addEventListener('click', () => {
        const canvas = document.querySelector('#qr-container canvas');
        const img = document.querySelector('#qr-container img');
        const dataUrl = canvas ? canvas.toDataURL('image/png') : img?.src;
        if (!dataUrl) {
            mostrarToast('No se pudo generar el archivo QR', true);
            return;
        }
        const enlace = document.createElement('a');
        enlace.href = dataUrl;
        enlace.download = `qr-${(configCache?.nombre_negocio || 'catalogo').toLowerCase().replace(/\s+/g, '-')}.png`;
        enlace.click();
    });

    // Submits de formularios
    document.getElementById('product-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarProducto();
    });

    document.getElementById('category-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarCategoria();
    });

    document.getElementById('ad-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarAnuncio();
    });

    document.getElementById('config-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await guardarConfiguracion();
    });

    document.getElementById('btn-reset-logo')?.addEventListener('click', () => {
        if (!esSuperadmin) return;
        document.getElementById('cfg-logo-actual').value = '';
        document.getElementById('cfg-logo-file').value = '';
        marcarSucio('config', true);
        mostrarToast('Logo restablecido. Recuerda guardar la configuración');
    });

    // Acciones lista productos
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

    // Acciones lista categorías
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

    // Acciones lista anuncios
    document.getElementById('admin-ads-list').addEventListener('click', async (e) => {
        const btnSwap = e.target.closest('[data-swap-ad]');
        const btnToggle = e.target.closest('[data-toggle-ad]');
        const btnDel = e.target.closest('[data-del-ad]');

        if (btnSwap) {
            const ad = anunciosCache.find(a => a.id === btnSwap.dataset.swapAd);
            if (ad) {
                ad.posicion = ad.posicion === 'der' ? 'izq' : 'der';
                await persistirAnuncios();
                mostrarToast('Ubicación del anuncio actualizada');
            }
        } else if (btnToggle) {
            const ad = anunciosCache.find(a => a.id === btnToggle.dataset.toggleAd);
            if (ad) {
                ad.activo = ad.activo === false;
                await persistirAnuncios();
                mostrarToast(ad.activo ? 'Anuncio activado' : 'Anuncio ocultado');
            }
        } else if (btnDel) {
            const id = btnDel.dataset.delAd;
            confirmarEliminacion(
                '¿Eliminar anuncio?',
                'Este banner dejará de mostrarse en el catálogo público.',
                async () => {
                    anunciosCache = anunciosCache.filter(a => a.id !== id);
                    await persistirAnuncios();
                    mostrarToast('Anuncio eliminado');
                }
            );
        }
    });
});