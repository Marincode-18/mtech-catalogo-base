// js/theme.js
import { supabase } from './supabaseClient.js';

let mediaQueryOscuro = null;
let configActual = null;

const DIAS_SEMANA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_ORDEN = [1, 2, 3, 4, 5, 6, 0];

export function obtenerSimboloMoneda(moneda) {
    return moneda === 'EUR' ? '€' : '$';
}

export async function obtenerTasaBCV(moneda = 'USD', forzar = false) {
    const tipo = moneda === 'EUR' ? 'EUR' : 'USD';
    const cacheKey = `mtech_bcv_${tipo}`;

    if (!forzar) {
        try {
            const guardado = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
            if (guardado && (Date.now() - guardado.ts) < 15 * 60 * 1000) {
                return guardado;
            }
        } catch { /* ignorar caché corrupta */ }
    }

    const endpoint = tipo === 'EUR'
        ? 'https://ve.dolarapi.com/v1/euros/oficial'
        : 'https://ve.dolarapi.com/v1/dolares/oficial';

    try {
        const res = await fetch(endpoint);
        if (!res.ok) throw new Error('API no disponible');
        const data = await res.json();
        const valor = Number(data.promedio || data.venta || data.compra);
        if (!valor || Number.isNaN(valor)) throw new Error('Valor inválido');

        const resultado = {
            tasa: valor,
            fecha: data.fechaActualizacion || null,
            ts: Date.now()
        };
        sessionStorage.setItem(cacheKey, JSON.stringify(resultado));
        return resultado;
    } catch (err) {
        console.warn('No se pudo obtener tasa BCV automática, usando respaldo manual:', err.message);
        return null;
    }
}

function formatearHora12(hora24) {
    if (!hora24 || !hora24.includes(':')) return '';
    const [hStr, mStr] = hora24.split(':');
    let h = parseInt(hStr, 10);
    const sufijo = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${mStr} ${sufijo}`;
}

function aMinutos(hora24) {
    const [h, m] = (hora24 || '00:00').split(':').map(Number);
    return (h * 60) + (m || 0);
}

export function generarResumenHorario(estructurado) {
    if (!estructurado) return '';
    const grupos = [];

    DIAS_ORDEN.forEach(dia => {
        const cfg = estructurado[String(dia)];
        const clave = cfg?.abierto ? `${cfg.abre}-${cfg.cierra}` : 'CERRADO';
        const ultimo = grupos[grupos.length - 1];

        if (ultimo && ultimo.clave === clave) {
            ultimo.dias.push(dia);
        } else {
            grupos.push({ clave, cfg, dias: [dia] });
        }
    });

    return grupos
        .filter(g => g.clave !== 'CERRADO')
        .map(g => {
            const etiquetaDias = g.dias.length === 1
                ? DIAS_SEMANA[g.dias[0]]
                : `${DIAS_SEMANA[g.dias[0]]} - ${DIAS_SEMANA[g.dias[g.dias.length - 1]]}`;
            return `${etiquetaDias}: ${formatearHora12(g.cfg.abre)} - ${formatearHora12(g.cfg.cierra)}`;
        })
        .join(' · ');
}

export function evaluarEstadoHorario(config) {
    if (config?.horario_modo !== 'estructurado' || !config?.horario_estructurado) {
        return {
            modo: 'texto',
            estaAbierto: null,
            textoHoy: config?.horario || '',
            textoCompleto: config?.horario || ''
        };
    }

    const ahoraVE = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Caracas' }));
    const diaHoy = ahoraVE.getDay();
    const diaAyer = (diaHoy + 6) % 7;
    const minutosAhora = (ahoraVE.getHours() * 60) + ahoraVE.getMinutes();

    const cfgHoy = config.horario_estructurado[String(diaHoy)];
    const cfgAyer = config.horario_estructurado[String(diaAyer)];

    let estaAbierto = false;

    if (cfgHoy?.abierto) {
        const ini = aMinutos(cfgHoy.abre);
        const fin = aMinutos(cfgHoy.cierra);
        if (fin > ini) {
            estaAbierto = minutosAhora >= ini && minutosAhora < fin;
        } else {
            // Horario que cruza la medianoche (ej. 6:00 PM a 2:00 AM)
            estaAbierto = minutosAhora >= ini;
        }
    }

    // Revisar si sigue abierto del turno nocturno de ayer
    if (!estaAbierto && cfgAyer?.abierto) {
        const iniAyer = aMinutos(cfgAyer.abre);
        const finAyer = aMinutos(cfgAyer.cierra);
        if (finAyer <= iniAyer && minutosAhora < finAyer) {
            estaAbierto = true;
        }
    }

    const textoHoy = cfgHoy?.abierto
        ? `Hoy (${DIAS_SEMANA[diaHoy]}): ${formatearHora12(cfgHoy.abre)} - ${formatearHora12(cfgHoy.cierra)}`
        : `Hoy (${DIAS_SEMANA[diaHoy]}): Cerrado`;

    return {
        modo: 'estructurado',
        estaAbierto,
        textoHoy,
        textoCompleto: generarResumenHorario(config.horario_estructurado)
    };
}

function resolverEsOscuro(modoConfig) {
    if (modoConfig === 'dark' || modoConfig === true) return true;
    if (modoConfig === 'light' || modoConfig === false) return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function actualizarIconoPestana(urlIcono) {
    const elFavicon = document.getElementById('dynamic-favicon');
    const elAppleIcon = document.getElementById('dynamic-apple-icon');

    if (elFavicon) {
        elFavicon.href = urlIcono;
    } else {
        const link = document.createElement('link');
        link.id = 'dynamic-favicon';
        link.rel = 'icon';
        link.href = urlIcono;
        document.head.appendChild(link);
    }

    if (elAppleIcon) {
        elAppleIcon.href = urlIcono;
    }
}

function aplicarApariencia(config) {
    const root = document.documentElement;
    root.style.setProperty('--color-primario', config.color_primario || '#22C55E');

    const modo = config.modo_tema || (config.tema_oscuro === false ? 'light' : 'auto');
    const esOscuro = resolverEsOscuro(modo);

    document.body.classList.toggle('tema-claro', !esOscuro);

    const elThemeColor = document.querySelector('meta[name="theme-color"]');
    if (elThemeColor) {
        elThemeColor.setAttribute('content', esOscuro ? '#09090B' : '#F1F5F9');
    }

    const logoOscuro = 'assets/brand/logo-mtech-dark.jpeg';
    const logoClaro = 'assets/brand/logo-mtech-light.jpeg';

    const logoMarcaAuto = esOscuro ? logoOscuro : logoClaro;
    const logoPrincipal = config.logo_url || logoMarcaAuto;
    const nombreNegocio = config.nombre_negocio || 'Tienda Digital';
    const esAdmin = Boolean(document.getElementById('admin-section'));

    document.title = esAdmin
        ? `Panel Admin | ${nombreNegocio}`
        : `${nombreNegocio} | Catálogo Digital`;

    actualizarIconoPestana(logoPrincipal);

    const elNombre = document.getElementById('store-name');
    const elLogo = document.getElementById('store-logo');
    const elLogoFooter = document.getElementById('footer-brand-logo');
    const elHorario = document.getElementById('store-schedule');
    const elEstado = document.getElementById('store-status-badge');
    const elDireccion = document.getElementById('store-address');
    const elTasa = document.getElementById('store-rate');

    if (elNombre) elNombre.textContent = nombreNegocio;
    if (elLogo) elLogo.src = logoPrincipal;
    if (elLogoFooter) elLogoFooter.src = logoMarcaAuto;
    if (elDireccion) elDireccion.textContent = config.direccion || '';

    const estadoHorario = config.estado_horario || evaluarEstadoHorario(config);
    if (elHorario) {
        elHorario.textContent = estadoHorario.textoHoy || config.horario || '';
        elHorario.title = estadoHorario.textoCompleto || '';
    }

    if (elEstado) {
        if (estadoHorario.estaAbierto === null) {
            elEstado.classList.add('hidden');
        } else {
            elEstado.classList.remove('hidden');
            elEstado.textContent = estadoHorario.estaAbierto ? '● Abierto' : '● Cerrado';
            elEstado.className = estadoHorario.estaAbierto
                ? 'inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
                : 'inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 border border-red-500/30';
        }
    }

    if (elTasa) {
        if (config.mostrar_bs) {
            const tasaMostrar = Number(config.tasa_efectiva || config.tasa_bcv || 50);
            const tasaFormateada = tasaMostrar.toLocaleString('es-VE', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
            const etiquetaMoneda = config.moneda === 'EUR' ? 'BCV €' : 'BCV $';
            const prefijo = config.tasa_origen === 'api' ? etiquetaMoneda : 'Tasa ref.';
            elTasa.textContent = `${prefijo}: Bs ${tasaFormateada}`;
            elTasa.style.display = '';
        } else {
            elTasa.textContent = '';
            elTasa.style.display = 'none';
        }
    }
}

export async function cargarConfiguracionMarca() {
    const { data, error } = await supabase
        .from('configuracion')
        .select('*')
        .eq('id', 1)
        .single();

    if (error) {
        console.error('Error cargando configuración:', error.message);
        return null;
    }

    const moneda = data.moneda === 'EUR' ? 'EUR' : 'USD';
    let tasaEfectiva = Number(data.tasa_bcv || 50);
    let tasaOrigen = 'manual';

    if (data.tasa_automatica !== false) {
        const apiRes = await obtenerTasaBCV(moneda);
        if (apiRes?.tasa) {
            tasaEfectiva = apiRes.tasa;
            tasaOrigen = 'api';
        }
    }

    configActual = {
        ...data,
        moneda,
        simbolo_moneda: obtenerSimboloMoneda(moneda),
        tasa_manual: Number(data.tasa_bcv || 50),
        tasa_efectiva: tasaEfectiva,
        tasa_origen: tasaOrigen,
        estado_horario: evaluarEstadoHorario(data)
    };

    aplicarApariencia(configActual);

    if (!mediaQueryOscuro && window.matchMedia) {
        mediaQueryOscuro = window.matchMedia('(prefers-color-scheme: dark)');
        mediaQueryOscuro.addEventListener('change', () => {
            if (configActual) aplicarApariencia(configActual);
        });
    }

    return configActual;
}