import type { ReactNode } from 'react'
import { ChevronDownIcon } from './menuIcons'

export default function DisclosureSummary({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <summary className={`flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden ${className}`}>
      <ChevronDownIcon className="h-5 w-5 -rotate-90 transition-transform [details[open]>summary>&]:rotate-0" />
      {children}
    </summary>
  )
}
