/**
 * Utility to format all timestamps in Indian Standard Time (IST - Asia/Kolkata)
 */

export function parseUTCDate(input: any): Date {
  if (!input) return new Date()
  if (input instanceof Date) return input
  const str = String(input).trim()
  if (!str.endsWith('Z') && !str.includes('+') && !str.includes('Z')) {
    return new Date(str.replace(' ', 'T') + 'Z')
  }
  return new Date(str)
}

export function formatIST(dateInput: any): string {
  if (!dateInput) return '—'
  try {
    const date = parseUTCDate(dateInput)
    return (
      date.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }) + ' IST'
    )
  } catch {
    return String(dateInput)
  }
}

export function formatISTTime(dateInput: any): string {
  if (!dateInput) return '—'
  try {
    const date = parseUTCDate(dateInput)
    return (
      date.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }) + ' IST'
    )
  } catch {
    return String(dateInput)
  }
}
