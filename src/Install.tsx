import { useState, useEffect } from 'react'
import { Smartphone } from 'lucide-react'

interface InstallEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: string }>
}
let pending: InstallEvent | undefined
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  pending = e as InstallEvent
  window.dispatchEvent(new Event('install-ready'))
})
window.addEventListener('appinstalled', () => {
  pending = undefined
  window.dispatchEvent(new Event('install-ready'))
})
export default function Install() {
  const [ready, set] = useState(!!pending)
  useEffect(() => {
    const update = () => set(!!pending)
    window.addEventListener('install-ready', update)
    return () => window.removeEventListener('install-ready', update)
  }, [])
  if (matchMedia('(display-mode: standalone)').matches) return null
  if (!ready)
    return (
      <details className="install">
        <summary>添加到主屏幕</summary>
        <p>
          在手机浏览器的菜单中选择「安装应用」或「添加到主屏幕」。iPhone 请用
          Safari，轻点「分享」后选择「添加到主屏幕」。
        </p>
      </details>
    )
  return (
    <button
      className="install"
      onClick={async () => {
        if (!pending) return
        const prompt = pending
        pending = undefined
        await prompt.prompt()
        await prompt.userChoice
        set(false)
      }}
    >
      <Smartphone />
      添加到主屏幕
    </button>
  )
}
