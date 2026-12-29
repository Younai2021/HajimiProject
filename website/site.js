const language = document.querySelector('#locale')
const labels = [...document.querySelectorAll('[data-en]')].map(node => [node, node.textContent])
function setLanguage(english) {
  document.documentElement.lang = english ? 'en' : 'zh-CN'
  document.title = english ? 'Hajimi | 3D desktop companion' : 'Hajimi · 哈基米 | 3D 桌面伙伴'
  for (const [node, original] of labels) node.textContent = english ? node.dataset.en : original
  language.querySelector('span').textContent = english ? '中文' : 'EN'
  language.setAttribute('aria-label', english ? '切换到中文' : 'Switch to English')
}
language.onclick = () => setLanguage(document.documentElement.lang !== 'en')
if (new URLSearchParams(location.search).get('lang') === 'en') setLanguage(true)

const choices = document.querySelectorAll('.choices button')
for (const button of choices) button.onclick = () => {
  for (const item of choices) {
    item.setAttribute('aria-pressed', String(item === button))
    document.getElementById(item.getAttribute('aria-controls')).hidden = item !== button
  }
}
