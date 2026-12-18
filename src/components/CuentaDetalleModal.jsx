import React, { useEffect, useState } from 'react';

const ORIGIN_LABELS = {
  mesero: { text: 'Mesero', cls: 'bg-[#2a2c2d] text-[#c4c7c7] border-[#444748]' },
  pedido_qr: { text: 'Pedido QR', cls: 'bg-sky-500/15 text-sky-200 border-sky-400/40' },
  creditos: { text: 'Créditos', cls: 'bg-[#604403]/55 text-[#ffdea5] border-[#e9c176]/50' },
  obsequio: { text: 'Obsequio', cls: 'bg-rose-500/15 text-rose-200 border-rose-400/40' },
};

function formatDateTimeShort(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
}

export default function CuentaDetalleModal({
  open,
  onClose,
  loading,
  error,
  data,
  onRefresh,
  formatCOP,
}) {
  const [filterTab, setFilterTab] = useState('todo'); // 'todo' | 'solicitados' | 'obsequios'

  useEffect(() => {
    if (!open) setFilterTab('todo');
  }, [open]);

  if (!open) return null;

  const productosSolicitados = Array.isArray(data?.productos_solicitados)
    ? data.productos_solicitados
    : [];
  const obsequiosEnviados = Array.isArray(data?.obsequios_enviados)
    ? data.obsequios_enviados
    : [];
  const obsequiosRecibidos = Array.isArray(data?.obsequios_recibidos)
    ? data.obsequios_recibidos
    : [];
  const obsequiosDetalleCuenta = Array.isArray(data?.obsequios_detalle_cuenta)
    ? data.obsequios_detalle_cuenta
    : [];
  const pedidosPendientes = Array.isArray(data?.pedidos_qr_pendientes)
    ? data.pedidos_qr_pendientes
    : [];
  const resumen = data?.resumen || {
    subtotal: 0,
    descuento: 0,
    total_acumulado: 0,
    total_abonado: 0,
    saldo_pendiente: 0,
    total_productos_solicitados: 0,
    total_obsequios_enviados: 0,
    cantidad_productos_solicitados: 0,
    cantidad_obsequios_enviados: 0,
    cantidad_obsequios_recibidos: 0,
    cantidad_pedidos_pendientes: 0,
  };

  const countSolicitados = productosSolicitados.length + pedidosPendientes.length;
  const countObsequios =
    (obsequiosEnviados.length > 0 ? obsequiosEnviados.length : obsequiosDetalleCuenta.length) +
    obsequiosRecibidos.length;

  const showSolicitadosSection = filterTab === 'todo' || filterTab === 'solicitados';
  const showObsequiosSection = filterTab === 'todo' || filterTab === 'obsequios';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-2.5 sm:p-4 safe-area-modal"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Detalle de tu cuenta"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[86dvh] bg-[#1a1c1c] border border-[#e9c176]/70 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Cabecera fija */}
        <div className="p-4 border-b border-[#444748]/60 space-y-3 bg-[#151717]">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-widest text-[#e9c176] font-bold">
                🧾 Detalle de tu cuenta
              </p>
              <h2 className="font-headline-sm text-lg text-[#ffdea5] truncate mt-0.5">
                {data?.cuenta?.referencia_mesa || 'Tu mesa'}
                {data?.cuenta?.nombre_cliente ? ` · ${data.cuenta.nombre_cliente}` : ''}
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={loading}
                onClick={onRefresh}
                className="px-2.5 py-1.5 rounded-lg border border-[#444748] text-[11px] text-[#c4c7c7] hover:border-[#e9c176] hover:text-[#ffdea5] disabled:opacity-50 transition"
              >
                {loading ? 'Cargando...' : '↻ Actualizar'}
              </button>
              <button
                type="button"
                aria-label="Cerrar detalle de cuenta"
                onClick={onClose}
                className="px-2 py-1 text-sm text-[#c4c7c7] hover:text-white"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 bg-[#111313] p-1 rounded-xl border border-[#444748]/50">
            <button
              type="button"
              onClick={() => setFilterTab('todo')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition ${
                filterTab === 'todo'
                  ? 'bg-[#e9c176] text-[#261900]'
                  : 'text-[#c4c7c7] hover:text-white'
              }`}
            >
              Todo
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('solicitados')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition ${
                filterTab === 'solicitados'
                  ? 'bg-[#e9c176] text-[#261900]'
                  : 'text-[#c4c7c7] hover:text-white'
              }`}
            >
              Solicitados ({countSolicitados})
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('obsequios')}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold transition ${
                filterTab === 'obsequios'
                  ? 'bg-[#e9c176] text-[#261900]'
                  : 'text-[#c4c7c7] hover:text-white'
              }`}
            >
              Obsequios ({countObsequios})
            </button>
          </div>
        </div>

        {/* Contenido desplazable */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading && !data ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-xs text-[#c4c7c7]">
              <div className="w-8 h-8 rounded-full border-2 border-[#e9c176]/30 border-t-[#e9c176] animate-spin" />
              <span>Consultando el detalle de tu cuenta...</span>
            </div>
          ) : error && !data ? (
            <div className="bg-rose-500/10 border border-rose-400/40 rounded-xl p-4 text-center space-y-2.5">
              <p className="text-xs text-rose-200">{error}</p>
              <button
                type="button"
                onClick={onRefresh}
                className="px-3.5 py-1.5 rounded-lg bg-[#e9c176] text-[#261900] text-xs font-bold hover:bg-[#ffdea5] transition"
              >
                Reintentar
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="bg-rose-500/10 border border-rose-400/35 rounded-xl px-3 py-2 text-[11px] text-rose-200">
                  {error}
                </div>
              )}

              {/* Pedidos QR pendientes por confirmar */}
              {showSolicitadosSection && pedidosPendientes.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] uppercase tracking-wider font-bold text-amber-300">
                      ⏳ Pendientes de confirmación por el mesero ({pedidosPendientes.length})
                    </h3>
                  </div>
                  <div className="space-y-2">
                    {pedidosPendientes.map((ped) => (
                      <div
                        key={`pend-${ped.id}`}
                        className="bg-amber-500/10 border border-amber-400/40 rounded-xl p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-amber-200">
                            Pedido QR #{ped.id} · En espera
                          </span>
                          <span className="font-bold text-amber-200 whitespace-nowrap">
                            {formatCOP(ped.total)}
                          </span>
                        </div>
                        <div className="space-y-0.5 text-[11px] text-[#e3e2e2]">
                          {(ped.items || []).map((it, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                {it.cantidad}x {it.nombre}
                              </span>
                              <span className="text-[#c4c7c7] shrink-0">
                                {formatCOP(it.subtotal)}
                              </span>
                            </div>
                          ))}
                        </div>
                        {ped.nota && (
                          <p className="text-[11px] text-amber-100/80 italic">
                            Nota: {ped.nota}
                          </p>
                        )}
                        <p className="text-[10px] text-amber-200/80">
                          Aún no sumado al total hasta que el mesero lo acepte.
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Productos solicitados y cargados a la mesa */}
              {showSolicitadosSection && (
                <section className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] uppercase tracking-wider font-bold text-[#ffdea5]">
                      🍽️ Productos solicitados ({productosSolicitados.length})
                    </h3>
                    <span className="text-xs font-bold text-[#e9c176]">
                      {formatCOP(resumen.total_productos_solicitados)}
                    </span>
                  </div>

                  {productosSolicitados.length === 0 ? (
                    <div className="bg-[#121414] border border-[#444748]/50 rounded-xl p-3.5 text-center text-xs text-[#8e9192]">
                      Aún no tienes productos solicitados cargados a tu mesa.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {productosSolicitados.map((item) => {
                        const originBadge = ORIGIN_LABELS[item.origen] || ORIGIN_LABELS.mesero;
                        const timeStr = formatDateTimeShort(item.created_at);
                        return (
                          <div
                            key={`sol-${item.id}`}
                            className="bg-[#121414] border border-[#444748]/60 rounded-xl p-3 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start gap-2">
                                <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#2a2210] border border-[#e9c176]/50 text-[#ffdea5] text-[11px] font-bold">
                                  {item.cantidad}x
                                </span>
                                <p className="text-xs sm:text-sm font-semibold text-[#e3e2e2] leading-snug break-words">
                                  {item.nombre}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                <span
                                  className={`px-1.5 py-0.5 rounded border font-semibold ${originBadge.cls}`}
                                >
                                  {originBadge.text}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border font-semibold ${
                                    item.estado_pedido === 'entregado'
                                      ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/40'
                                      : 'bg-amber-500/15 text-amber-200 border-amber-400/40'
                                  }`}
                                >
                                  {item.estado_pedido === 'entregado' ? 'Entregado' : 'En preparación'}
                                </span>
                                {timeStr && <span className="text-[#8e9192]">{timeStr}</span>}
                              </div>
                              {item.notas && (
                                <p className="text-[11px] text-[#c4c7c7] italic break-words">
                                  {item.notas}
                                </p>
                              )}
                            </div>

                            <div className="text-right shrink-0">
                              <p className="text-xs sm:text-sm font-bold text-[#ffdea5] whitespace-nowrap">
                                {formatCOP(item.subtotal)}
                              </p>
                              {Number(item.cantidad) > 1 && (
                                <p className="text-[10px] text-[#8e9192] whitespace-nowrap">
                                  {formatCOP(item.precio_unitario)} c/u
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Productos obsequiados (enviados por esta mesa + recibidos como cortesía) */}
              {showObsequiosSection && (
                <section className="space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[11px] uppercase tracking-wider font-bold text-[#ffdea5]">
                        🎁 Obsequios que enviaron ({obsequiosEnviados.length || obsequiosDetalleCuenta.length})
                      </h3>
                      <span className="text-xs font-bold text-[#e9c176]">
                        {formatCOP(resumen.total_obsequios_enviados)}
                      </span>
                    </div>

                    {obsequiosEnviados.length > 0 ? (
                      <div className="space-y-2">
                        {obsequiosEnviados.map((obs) => {
                          const timeStr = formatDateTimeShort(obs.created_at);
                          const items = Array.isArray(obs.items) ? obs.items : [];
                          return (
                            <div
                              key={`obs-env-${obs.id}`}
                              className="bg-[#1b1518] border border-[#e9c176]/45 rounded-xl p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs sm:text-sm font-bold text-[#ffdea5] truncate">
                                    🎁 Para {obs.referencia_destino}
                                  </p>
                                  {timeStr && (
                                    <p className="text-[10px] text-[#8e9192]">
                                      Enviado a las {timeStr}
                                    </p>
                                  )}
                                </div>
                                <span className="text-xs sm:text-sm font-bold text-[#e9c176] shrink-0 whitespace-nowrap">
                                  {formatCOP(obs.total)}
                                </span>
                              </div>

                              {items.length > 0 ? (
                                <div className="bg-[#121414]/80 border border-[#444748]/40 rounded-lg px-2.5 py-2 space-y-1">
                                  {items.map((it, idx) => (
                                    <div
                                      key={idx}
                                      className="flex items-center justify-between gap-2 text-[11px] text-[#e3e2e2]"
                                    >
                                      <span className="truncate">
                                        {it.cantidad}x {it.nombre}
                                      </span>
                                      <span className="text-[#ffdea5] font-semibold shrink-0">
                                        {formatCOP(it.subtotal)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                obs.resumen_productos && (
                                  <p className="text-xs text-[#e3e2e2]">{obs.resumen_productos}</p>
                                )
                              )}

                              {obs.mensaje_envio_texto && (
                                <p className="text-[11px] text-[#c4c7c7] italic">
                                  &quot;{obs.mensaje_envio_texto}&quot;
                                </p>
                              )}

                              {obs.respuesta_texto && (
                                <div className="bg-emerald-500/10 border border-emerald-400/35 rounded-lg px-2.5 py-1.5 text-[11px] text-emerald-200">
                                  💬 Respuesta de {obs.referencia_destino}: &quot;{obs.respuesta_texto}&quot;
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : obsequiosDetalleCuenta.length > 0 ? (
                      <div className="space-y-2">
                        {obsequiosDetalleCuenta.map((item) => (
                          <div
                            key={`obs-det-${item.id}`}
                            className="bg-[#1b1518] border border-[#e9c176]/45 rounded-xl p-3 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="text-xs sm:text-sm font-semibold text-[#ffdea5]">
                                {item.cantidad}x {item.nombre}
                              </p>
                              {item.notas && (
                                <p className="text-[11px] text-[#c4c7c7] break-words">
                                  {item.notas}
                                </p>
                              )}
                            </div>
                            <span className="text-xs sm:text-sm font-bold text-[#e9c176] shrink-0 whitespace-nowrap">
                              {formatCOP(item.subtotal)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="bg-[#121414] border border-[#444748]/50 rounded-xl p-3 text-center text-xs text-[#8e9192]">
                        No han enviado obsequios a otras mesas todavía.
                      </div>
                    )}
                  </div>

                  {/* Obsequios recibidos (cortesía de otras mesas) */}
                  {obsequiosRecibidos.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <h3 className="text-[11px] uppercase tracking-wider font-bold text-emerald-300">
                        🥂 Obsequios que recibieron ({obsequiosRecibidos.length})
                      </h3>
                      <div className="space-y-2">
                        {obsequiosRecibidos.map((obs) => (
                          <div
                            key={`obs-rec-${obs.id}`}
                            className="bg-emerald-950/30 border border-emerald-400/40 rounded-xl p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs sm:text-sm font-bold text-emerald-200 truncate">
                                De {obs.referencia_origen}
                              </p>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-200 shrink-0">
                                Cortesía · $0 en tu cuenta
                              </span>
                            </div>
                            <p className="text-xs text-[#e3e2e2]">{obs.resumen_productos}</p>
                            {obs.mensaje_envio_texto && (
                              <p className="text-[11px] text-[#c4c7c7] italic">
                                &quot;{obs.mensaje_envio_texto}&quot;
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>

        {/* Pie fijo con resumen de valores */}
        <div
          className="p-4 border-t border-[#444748]/60 bg-[#151717] space-y-1.5"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="flex items-center justify-between text-xs text-[#c4c7c7]">
            <span>Consumo de tu mesa</span>
            <span className="font-semibold text-[#e3e2e2]">
              {formatCOP(resumen.total_productos_solicitados)}
            </span>
          </div>
          {Number(resumen.total_obsequios_enviados) > 0 && (
            <div className="flex items-center justify-between text-xs text-[#c4c7c7]">
              <span>Obsequios enviados</span>
              <span className="font-semibold text-[#e9c176]">
                {formatCOP(resumen.total_obsequios_enviados)}
              </span>
            </div>
          )}
          {Number(resumen.descuento) > 0 && (
            <div className="flex items-center justify-between text-xs text-emerald-300">
              <span>Descuento</span>
              <span className="font-semibold">-{formatCOP(resumen.descuento)}</span>
            </div>
          )}
          {Number(resumen.total_abonado) > 0 && (
            <div className="flex items-center justify-between text-xs text-emerald-300">
              <span>Abonado</span>
              <span className="font-semibold">-{formatCOP(resumen.total_abonado)}</span>
            </div>
          )}
          <div className="flex items-center justify-between pt-2 border-t border-[#444748]/50">
            <span className="text-sm font-bold text-[#ffdea5]">
              {Number(resumen.total_abonado) > 0 ? 'Saldo pendiente' : 'Total cuenta'}
            </span>
            <span className="text-lg font-extrabold text-[#e9c176]">
              {formatCOP(
                Number(resumen.total_abonado) > 0
                  ? resumen.saldo_pendiente
                  : resumen.total_acumulado
              )}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
