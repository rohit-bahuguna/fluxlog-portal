import { useEffect, useRef } from 'preact/hooks'
import ApexCharts from 'apexcharts'
import type { ApexOptions } from 'apexcharts'

interface DataPoint {
  label: string
  value: number
}

interface ChartCardProps {
  title: string
  data: DataPoint[]
  color?: string
  unit?: string
}

export function ChartCard({ title, data, color = '#3b82f6', unit = '' }: ChartCardProps) {
  const chartRef = useRef<HTMLDivElement>(null)
  const chartInstance = useRef<ApexCharts | null>(null)

  useEffect(() => {
    if (!chartRef.current) return

    const options: ApexOptions = {
      chart: {
        type: 'area',
        height: 120,
        sparkline: {
          enabled: true,
        },
        animations: {
          enabled: true,
          easing: 'easeinout',
          speed: 800,
        },
        background: 'transparent',
      },
      stroke: {
        curve: 'smooth',
        width: 2,
        colors: [color],
      },
      fill: {
        type: 'gradient',
        gradient: {
          shadeIntensity: 1,
          opacityFrom: 0.35,
          opacityTo: 0.05,
          stops: [0, 90, 100],
          colorStops: [
            {
              offset: 0,
              color: color,
              opacity: 0.4
            },
            {
              offset: 100,
              color: color,
              opacity: 0.0
            }
          ]
        },
      },
      series: [
        {
          name: title,
          data: data.map((d) => d.value),
        },
      ],
      xaxis: {
        categories: data.map((d) => d.label),
      },
      tooltip: {
        theme: 'dark',
        x: {
          show: true,
        },
        y: {
          formatter: (val: number) => `${val}${unit}`,
        },
        style: {
          fontSize: '10px',
          fontFamily: 'monospace',
        },
      },
      grid: {
        padding: {
          top: 10,
          right: 5,
          bottom: 5,
          left: 5,
        },
      },
    }

    if (chartInstance.current) {
      chartInstance.current.updateOptions(options)
    } else {
      chartInstance.current = new ApexCharts(chartRef.current, options)
      chartInstance.current.render()
    }

    return () => {
      if (chartInstance.current) {
        chartInstance.current.destroy()
        chartInstance.current = null
      }
    }
  }, [data, color, title, unit])

  const maxVal = data.length > 0 ? Math.max(...data.map((d) => d.value), 0) : 0

  return (
    <div class="bg-[#1d2027] border border-[#1e293b] rounded p-4 flex flex-col justify-between h-44">
      <div class="flex items-center justify-between border-b border-[#1e293b] pb-2 mb-2">
        <span class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300">
          {title}
        </span>
        <span class="text-[10px] font-mono text-slate-500">
          Max: {maxVal}{unit}
        </span>
      </div>

      <div class="w-full relative flex-1">
        <div ref={chartRef} class="w-full h-full min-h-30"></div>
      </div>
    </div>
  )
}
