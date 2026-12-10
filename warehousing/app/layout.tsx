import type { Metadata } from 'next'
import './globals.css'
import ConditionalLayout from './components/ConditionalLayout'

export const metadata: Metadata = { title: 'AFS Warehousing' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="flex h-screen bg-gray-50 overflow-hidden">
        <ConditionalLayout>{children}</ConditionalLayout>
      </body>
    </html>
  )
}
