interface StatCardProps {
  title: string
  value: string | number
  subtext?: string
}

export function StatCard({ title, value, subtext }: StatCardProps) {
  return (
    <div class="stats bg-[#1d2027] border border-[#424754] shadow-md w-full">
      <div class="stat p-5">
        <div class="stat-title text-xs font-mono uppercase tracking-wider text-[#8c909f]">{title}</div>
        <div class="stat-value text-3xl font-bold text-white mt-1">{value}</div>
        {subtext && <div class="stat-desc text-xs text-[#8c909f] mt-1">{subtext}</div>}
      </div>
    </div>
  )
}
