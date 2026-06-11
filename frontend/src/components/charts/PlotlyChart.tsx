import { useMemo } from 'react'
import Plot from 'react-plotly.js'
import type { Layout, Data, Config } from 'plotly.js'

// Dark theme tokens
const BG = '#111c30'
const PAPER = '#0d1526'
const GRID = '#243551'
const TEXT = '#b0bfd0'
const TEXT_BRIGHT = '#f1f5f9'
const BLUE = '#3b82f6'
const GREEN = '#10b981'
const AMBER = '#f59e0b'
const RED = '#ef4444'
const PURPLE = '#8b5cf6'
const CYAN = '#06b6d4'

export const PALETTE = [BLUE, GREEN, CYAN, PURPLE, AMBER, RED]

const BASE_LAYOUT: Partial<Layout> = {
  paper_bgcolor: PAPER,
  plot_bgcolor: BG,
  font: { family: 'Inter, system-ui, sans-serif', color: TEXT, size: 11 },
  margin: { l: 50, r: 20, t: 30, b: 40 },
  xaxis: {
    gridcolor: GRID, zerolinecolor: GRID, tickfont: { color: TEXT, size: 10 },
    linecolor: GRID, tickcolor: GRID,
  },
  yaxis: {
    gridcolor: GRID, zerolinecolor: GRID, tickfont: { color: TEXT, size: 10 },
    linecolor: GRID, tickcolor: GRID,
  },
  legend: {
    bgcolor: 'rgba(0,0,0,0)', font: { color: TEXT, size: 10 },
    orientation: 'h', x: 0, y: -0.15,
  },
  hovermode: 'x unified',
  hoverlabel: { bgcolor: BG, bordercolor: GRID, font: { color: TEXT_BRIGHT, size: 11 } },
}

const BASE_CONFIG: Partial<Config> = {
  displayModeBar: false,
  responsive: true,
}

interface BaseProps {
  height?: number
  className?: string
}

// ── Shared Y-axis tick builder (nice labels: $700 M, $1.2 MM, etc.) ─────────
function comboYTicks(vals: number[], nTicks = 5) {
  const pos = vals.filter(v => v > 0)
  if (!pos.length) return {} as { tickvals?: number[]; ticktext?: string[]; range?: [number,number] }
  const mn = Math.min(...pos) * 0.88
  const mx = Math.max(...pos) * 1.06
  const rawStep = (mx - mn) / nTicks
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep || 1)))
  const step = Math.ceil(rawStep / mag) * mag || 1
  const start = Math.floor(mn / step) * step
  const tv: number[] = [], tt: string[] = []
  for (let v = start; v <= mx + step * 0.5; v += step) {
    tv.push(v)
    const abs = Math.abs(v)
    if (abs >= 1e9)      tt.push(`$${+(v / 1e9).toFixed(1)} MM`)
    else if (abs >= 1e6) tt.push(`$${Math.round(v / 1e6)} M`)
    else if (abs >= 1e3) tt.push(`$${Math.round(v / 1e3)} K`)
    else                 tt.push(`$${v}`)
  }
  return { tickvals: tv, ticktext: tt, range: [mn, mx] as [number, number] }
}

// ── Line Chart ─────────────────────────────────────────────────────────────
interface LineProps extends BaseProps {
  series: Array<{ name: string; x: string[]; y: number[]; color?: string; dash?: 'solid'|'dash'|'dot' }>
  yFormat?: 'currency' | 'percent' | 'number'
  title?: string
  area?: boolean
}

export function LineChart({ series, height = 280, yFormat = 'number', title, area, className }: LineProps) {
  // Auto Y range: don't force 0 when values are far from it
  const allY = series.flatMap(s => s.y).filter(v => typeof v === 'number' && isFinite(v))
  const yMin = allY.length ? Math.min(...allY) : 0
  const yMax = allY.length ? Math.max(...allY) : 1
  const pad  = (yMax - yMin) * 0.08 || yMax * 0.08
  const autoRange: [number, number] = [Math.max(0, yMin - pad), yMax + pad]

  // Nice tick labels
  const { tickvals: yTV, ticktext: yTT } = yFormat === 'number' ? comboYTicks(allY.filter(v => v > 0)) : {}

  const data: Data[] = series.map((s, i) => ({
    type: 'scatter',
    mode: 'lines+markers',
    name: s.name,
    x: s.x,
    y: s.y,
    fill: area ? 'tozeroy' : undefined,
    fillcolor: area ? (s.color ?? PALETTE[i % PALETTE.length]) + '18' : undefined,
    line: { color: s.color ?? PALETTE[i % PALETTE.length], width: 2.5, dash: s.dash ?? 'solid' },
    marker: { size: 4, color: s.color ?? PALETTE[i % PALETTE.length] },
    hovertemplate: `<b>${s.name}</b>: %{y:,.0f}<extra></extra>`,
  }))

  const nX = series[0]?.x?.length ?? 0
  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    margin: { ...BASE_LAYOUT.margin, l: 72, b: 56 },
    xaxis: {
      ...BASE_LAYOUT.xaxis,
      type: 'category',          // ← fuerza categórico para que los meses no sean números
      tickangle: nX > 8 ? -40 : 0,
    },
    yaxis: {
      ...BASE_LAYOUT.yaxis,
      range: yFormat === 'number' && yTV ? autoRange : undefined,
      tickvals: yFormat === 'number' && yTV ? yTV as any : undefined,
      ticktext: yFormat === 'number' && yTT ? yTT as any : undefined,
      tickformat: yFormat === 'percent' ? '.1f' : yFormat === 'currency' ? ',.0f' : undefined,
      ticksuffix: yFormat === 'percent' ? '%' : undefined,
    },
    height,
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Bar Chart ──────────────────────────────────────────────────────────────
interface BarProps extends BaseProps {
  categories: string[]
  series: Array<{ name: string; values: number[]; color?: string }>
  horizontal?: boolean
  stacked?: boolean
  title?: string
}

export function BarChart({ categories, series, height = 280, horizontal, stacked, title, className }: BarProps) {
  const data: Data[] = series.map((s, i) => ({
    type: 'bar',
    name: s.name,
    x: horizontal ? s.values : categories,
    y: horizontal ? categories : s.values,
    orientation: horizontal ? 'h' : 'v',
    marker: { color: s.color ?? PALETTE[i % PALETTE.length], opacity: 0.85 },
    hovertemplate: `<b>${s.name}</b>: %{${horizontal ? 'x' : 'y'}:,.0f}<extra></extra>`,
  }))

  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    barmode: stacked ? 'stack' : 'group',
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    height,
    yaxis: {
      ...BASE_LAYOUT.yaxis,
      autorange: horizontal ? true : undefined,
    },
    xaxis: {
      ...BASE_LAYOUT.xaxis,
      autorange: horizontal ? undefined : undefined,
    },
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Waterfall Chart ────────────────────────────────────────────────────────
interface WaterfallProps extends BaseProps {
  labels: string[]
  values: number[]
  title?: string
}

export function WaterfallChart({ labels, values, height = 300, title, className }: WaterfallProps) {
  const data: Data[] = [{
    type: 'waterfall',
    orientation: 'v',
    x: labels,
    y: values,
    connector: { line: { color: GRID } },
    increasing: { marker: { color: GREEN } },
    decreasing: { marker: { color: RED } },
    totals: { marker: { color: BLUE } },
    hovertemplate: '<b>%{x}</b>: %{y:,.0f}<extra></extra>',
  } as any]

  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    height,
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Pie / Donut Chart ──────────────────────────────────────────────────────
interface PieProps extends BaseProps {
  labels: string[]
  values: number[]
  hole?: number
  title?: string
}

export function DonutChart({ labels, values, hole = 0.55, height = 260, title, className }: PieProps) {
  const data: Data[] = [{
    type: 'pie',
    labels,
    values,
    hole,
    marker: { colors: PALETTE },
    textinfo: 'percent',
    textfont: { color: TEXT_BRIGHT, size: 10 },
    hovertemplate: '<b>%{label}</b>: %{value:,.0f} (%{percent})<extra></extra>',
  }]

  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    height,
    showlegend: true,
    legend: { ...BASE_LAYOUT.legend, orientation: 'v', x: 1.02, y: 0.5 },
    margin: { l: 10, r: 120, t: 30, b: 10 },
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Gauge Chart (risk score / credit scoring style) ───────────────────────
interface GaugeProps extends BaseProps {
  value: number
  max?: number
  label?: string
  subtitle?: string
}

export function GaugeChart({ value, max = 100, label, subtitle, height = 160, className }: GaugeProps) {
  const v = Math.max(0, Math.min(value, max))
  const color = v >= 80 ? GREEN : v >= 60 ? AMBER : RED
  const data: Data[] = [{
    type: 'indicator' as any,
    mode: 'gauge+number',
    value: v,
    number: { font: { color: TEXT_BRIGHT, size: 32, family: 'Inter, system-ui, sans-serif' }, suffix: '' },
    title: label ? { text: label, font: { color: TEXT, size: 10 } } : undefined,
    gauge: {
      axis: {
        range: [0, max], tickwidth: 1, tickcolor: TEXT,
        tickfont: { size: 8, color: TEXT }, nticks: 6,
      },
      bar: { color, thickness: 0.22 },
      bgcolor: 'rgba(0,0,0,0)',
      borderwidth: 0,
      steps: [
        { range: [0,  40],  color: 'rgba(239,68,68,0.10)' },
        { range: [40, 70],  color: 'rgba(245,158,11,0.08)' },
        { range: [70, 100], color: 'rgba(16,185,129,0.08)' },
      ],
      threshold: {
        line: { color: color, width: 3 },
        thickness: 0.8,
        value: v,
      },
      shape: 'angular',
    },
  }]

  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    height,
    margin: { l: 20, r: 20, t: subtitle ? 30 : 20, b: 10 },
    annotations: subtitle ? [{
      text: subtitle,
      showarrow: false,
      xref: 'paper', yref: 'paper',
      x: 0.5, y: -0.05,
      font: { color: TEXT, size: 9 },
    }] : [],
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Pareto Chart (bar + cumulative % line, 80% reference) ─────────────────
interface ParetoProps extends BaseProps {
  labels: string[]
  values: number[]
  title?: string
  umbral80?: number   // index where 80% is crossed (for annotation)
}

export function ParetoChart({ labels, values, height = 300, title, umbral80, className }: ParetoProps) {
  const total = values.reduce((s, v) => s + v, 0) || 1
  let cum = 0
  const cumPct = values.map(v => { cum += v; return parseFloat((cum / total * 100).toFixed(1)) })

  const data: Data[] = [
    {
      type: 'bar',
      name: 'Valor',
      x: labels,
      y: values,
      marker: { color: BLUE, opacity: 0.82 },
      yaxis: 'y',
      hovertemplate: '<b>%{x}</b>: %{y:,.0f}<extra></extra>',
    } as any,
    {
      type: 'scatter',
      mode: 'lines+markers',
      name: '% Acumulado',
      x: labels,
      y: cumPct,
      yaxis: 'y2',
      line: { color: AMBER, width: 2 },
      marker: { size: 4, color: AMBER },
      hovertemplate: '<b>%{x}</b>: %{y:.1f}%<extra></extra>',
    } as any,
  ]

  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    height,
    yaxis: { ...BASE_LAYOUT.yaxis },
    yaxis2: {
      overlaying: 'y' as any,
      side: 'right' as any,
      range: [0, 110],
      tickformat: '.0f',
      ticksuffix: '%',
      gridcolor: 'rgba(0,0,0,0)',
      tickfont: { color: TEXT, size: 10 },
      linecolor: GRID,
      tickcolor: GRID,
    },
    shapes: [
      {
        type: 'line',
        x0: -0.5, x1: labels.length - 0.5,
        y0: 80, y1: 80,
        yref: 'y2' as any,
        line: { color: AMBER, width: 1, dash: 'dash' },
      },
    ],
    annotations: [
      {
        x: labels.length > 1 ? labels[Math.min(labels.length - 1, 2)] : labels[0],
        y: 80, yref: 'y2' as any,
        text: '80%', showarrow: false,
        font: { color: AMBER, size: 9 },
        xanchor: 'left' as any, yanchor: 'bottom' as any,
      },
    ],
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Forecast Chart (historical + 3 scenarios) ──────────────────────────────
interface ForecastProps extends BaseProps {
  historico: Array<{ periodo: string; real: number }>
  proyeccion: Array<{ periodo: string; base: number; optimista: number; pesimista: number }>
  title?: string
}

export function ForecastChart({ historico, proyeccion, height = 320, title, className }: ForecastProps) {
  const histX = historico.map(h => h.periodo)
  const histY = historico.map(h => h.real)
  const projX = proyeccion.map(p => p.periodo)

  const data: Data[] = [
    {
      type: 'scatter', mode: 'lines+markers', name: 'Histórico',
      x: histX, y: histY,
      line: { color: BLUE, width: 2 },
      marker: { size: 4, color: BLUE },
    },
    {
      type: 'scatter', mode: 'lines', name: 'Proyección Base',
      x: [histX[histX.length - 1], ...projX],
      y: [histY[histY.length - 1], ...proyeccion.map(p => p.base)],
      line: { color: GREEN, width: 2, dash: 'dash' },
    },
    {
      type: 'scatter', mode: 'lines', name: 'Optimista',
      x: [histX[histX.length - 1], ...projX],
      y: [histY[histY.length - 1], ...proyeccion.map(p => p.optimista)],
      line: { color: CYAN, width: 1.5, dash: 'dot' },
    },
    {
      type: 'scatter', mode: 'lines', name: 'Pesimista',
      x: [histX[histX.length - 1], ...projX],
      y: [histY[histY.length - 1], ...proyeccion.map(p => p.pesimista)],
      line: { color: AMBER, width: 1.5, dash: 'dot' },
    },
  ]

  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    height,
    shapes: [{
      type: 'line',
      x0: histX[histX.length - 1],
      x1: histX[histX.length - 1],
      y0: 0, y1: 1,
      yref: 'paper',
      line: { color: GRID, width: 1, dash: 'dash' },
    }],
  }

  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Combo Chart (bars + line on secondary % axis) ──────────────────────────
interface ComboProps extends BaseProps {
  x: string[]
  bars: number[]
  line: number[]
  barName?: string
  lineName?: string
  barColor?: string
  lineColor?: string
  title?: string
}

export function ComboChart({ x, bars, line, barName = 'Ventas', lineName = 'Margen %', barColor = BLUE, lineColor = '#ec4899', height = 280, title, className }: ComboProps) {
  const { tickvals, ticktext, range: yRange } = comboYTicks(bars)

  const data: Data[] = [
    {
      type: 'bar', name: barName, x, y: bars, yaxis: 'y',
      marker: { color: barColor, opacity: 0.85 },
      hovertemplate: `<b>%{x}</b><br>${barName}: %{y:,.0f}<extra></extra>`,
    } as any,
    {
      type: 'scatter', mode: 'lines+markers', name: lineName, x, y: line, yaxis: 'y2',
      line: { color: lineColor, width: 2.5 }, marker: { size: 5, color: lineColor },
      hovertemplate: `<b>%{x}</b><br>${lineName}: %{y:.1f}%<extra></extra>`,
    } as any,
  ]
  const layout: Partial<Layout> = {
    ...BASE_LAYOUT,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    height,
    margin: { ...BASE_LAYOUT.margin, l: 72, b: 56 },
    xaxis: {
      ...BASE_LAYOUT.xaxis,
      type: 'category',       // ← fuerza eje categórico (evita que Plotly lo trate como numérico)
      tickangle: x.length > 8 ? -40 : 0,
    },
    yaxis: {
      ...BASE_LAYOUT.yaxis,
      range: yRange,
      tickvals: tickvals as any,
      ticktext: ticktext as any,
    },
    yaxis2: {
      overlaying: 'y' as any, side: 'right' as any, range: [0, Math.max(100, ...line) * 1.1],
      ticksuffix: '%', tickfont: { color: lineColor, size: 10 },
      gridcolor: 'rgba(0,0,0,0)', zeroline: false,
    },
  }
  return (
    <div className={className}>
      <Plot data={data} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}

// ── Geo Chart (Chile map by region) ────────────────────────────────────────
interface GeoProps extends BaseProps {
  points: Array<{ lat: number; lon: number; value: number; label: string; sub?: string; color?: string }>
  title?: string
}

const _GEO_PALETTE = ['#06b6d4','#8b5cf6','#ec4899','#f59e0b','#10b981','#f43f5e','#14b8a6','#3b82f6']

export function GeoChart({ points, height = 360, title, className }: GeoProps) {
  const maxV = Math.max(...points.map(p => p.value), 1)
  const colors = points.map((p, i) => p.color ?? _GEO_PALETTE[i % _GEO_PALETTE.length])
  const lat    = points.map(p => p.lat)
  const lon    = points.map(p => p.lon)
  const hover  = points.map(p =>
    `<b>${p.label}</b><br>$${Math.round(p.value).toLocaleString('es-CL')}${p.sub ? '<br>' + p.sub : ''}`)
  const szCore  = points.map(p => 7  + (p.value / maxV) * 14)
  const szMid   = points.map(p => 16 + (p.value / maxV) * 22)
  const szOuter = points.map(p => 30 + (p.value / maxV) * 36)

  // 3-layer glow: outer halo → mid glow → bright core
  const outer: Data = {
    type: 'scattergeo', lat, lon, hoverinfo: 'none', showlegend: false,
    marker: { size: szOuter, color: colors, opacity: 0.07, line: { width: 0 } },
  } as any
  const mid: Data = {
    type: 'scattergeo', lat, lon, hoverinfo: 'none', showlegend: false,
    marker: { size: szMid, color: colors, opacity: 0.18, line: { width: 0 } },
  } as any
  const core: Data = {
    type: 'scattergeo', lat, lon, text: hover, hoverinfo: 'text', showlegend: false,
    marker: { size: szCore, color: colors, opacity: 1.0, line: { color: '#ffffff88', width: 1.2 } },
  } as any

  const layout: Partial<Layout> = {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor:  'rgba(0,0,0,0)',
    font: { family: 'Inter, system-ui, sans-serif', color: TEXT, size: 10 },
    height,
    title: title ? { text: title, font: { color: TEXT, size: 12 }, x: 0 } : undefined,
    geo: {
      scope:      'south america',
      resolution: 50,
      // Zoom tight to Chile: lat -57 (Magallanes) to -17 (Arica), lon -77 to -65
      lataxis:  { range: [-57, -16] },
      lonaxis:  { range: [-77, -63] },
      projection: { type: 'mercator' } as any,
      showland:       true,  landcolor:      '#030f22',
      showocean:      true,  oceancolor:     '#010810',
      showlakes:      false,
      // Borders visible — light steel-blue so Chile outline stands out
      showcountries:  true,  countrycolor:   '#2060a8',
      showsubunits:   true,  subunitcolor:   '#2060a8',
      showcoastlines: true,  coastlinecolor: '#3070c0',
      bgcolor:        'rgba(0,0,0,0)',
      showframe:      false,
      // Thicker lines via subunit/coast width not available in geo; color contrast is the lever
    } as any,
    margin: { l: 0, r: 0, t: title ? 28 : 0, b: 0 },
    hoverlabel: { bgcolor: '#0f172a', bordercolor: '#1e293b', font: { color: '#f1f5f9', size: 11 } },
  }

  return (
    <div className={className}>
      <Plot data={[outer, mid, core]} layout={layout} config={BASE_CONFIG} style={{ width: '100%' }} useResizeHandler />
    </div>
  )
}
