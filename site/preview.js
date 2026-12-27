const preview = document.querySelector('[data-preview]')
const navigation = preview.querySelector('.preview-nav')
const tabs = Array.from(navigation.querySelectorAll('a'))
const panels = tabs.map((tab) => document.getElementById(tab.hash.slice(1)))

navigation.setAttribute('role', 'tablist')
tabs.forEach((tab, index) => {
  const panel = panels[index]
  tab.parentElement.setAttribute('role', 'presentation')
  tab.setAttribute('role', 'tab')
  tab.setAttribute('aria-controls', panel.id)
  panel.setAttribute('role', 'tabpanel')
  panel.tabIndex = 0

  tab.addEventListener('click', (event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    select(index)
  })

  tab.addEventListener('keydown', (event) => {
    let next = index
    switch (event.key) {
      case 'ArrowRight':
        next = (index + 1) % tabs.length
        break
      case 'ArrowLeft':
        next = (index + tabs.length - 1) % tabs.length
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = tabs.length - 1
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        select(index)
        return
      default:
        return
    }
    event.preventDefault()
    tabs.forEach((item, position) => {
      item.tabIndex = position === next ? 0 : -1
    })
    tabs[next].focus()
  })
})

function select(index) {
  tabs.forEach((tab, position) => {
    const active = position === index
    tab.setAttribute('aria-selected', String(active))
    tab.tabIndex = active ? 0 : -1
    panels[position].hidden = !active
  })
}

function selectLinkedPanel() {
  const index = tabs.findIndex((tab) => tab.hash === window.location.hash)
  if (index !== -1) select(index)
  return index
}

if (selectLinkedPanel() === -1) select(0)
window.addEventListener('hashchange', selectLinkedPanel)
navigation.addEventListener('focusout', (event) => {
  if (!navigation.contains(event.relatedTarget)) {
    tabs.forEach((tab) => {
      tab.tabIndex = tab.getAttribute('aria-selected') === 'true' ? 0 : -1
    })
  }
})
