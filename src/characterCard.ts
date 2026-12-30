import {marked} from 'marked'
import card from '../docs/CHARACTER.md?raw'

export function characterCard(portrait:()=>string){
  const dialog=document.querySelector<HTMLDialogElement>('#profile')!
  const open=document.querySelector<HTMLButtonElement>('#character-card')!
  const article=dialog.querySelector('article')!
  const menu=dialog.querySelector('aside div')!
  const settings=document.querySelector<HTMLButtonElement>('#settings')!

  function populate(){
    dialog.querySelector('img')!.src=portrait()
    // Only the checked-in character sheet is rendered. Skip repository navigation.
    const body=card.slice(card.indexOf('> 「'))
    article.innerHTML=marked.parse(body,{async:false})
    dialog.querySelector('blockquote')!.replaceWith(article.querySelector('blockquote')!)
    for(const link of article.querySelectorAll('a')){
      if(link.getAttribute('href')?.startsWith('https://')){
        link.target='_blank'
        link.rel='noopener noreferrer'
      }else link.replaceWith(...link.childNodes)
    }
    const headings=[...article.querySelectorAll('h2')]
    const tabs=headings.map((heading,index)=>{
      const tab=document.createElement('button')
      tab.textContent=heading.textContent!.replace(/^\d+\. /,'')
      tab.onclick=()=>{
        const scroller=getComputedStyle(article).overflowY==='auto'?article:dialog
        scroller.scrollTop+=heading.getBoundingClientRect().top-scroller.getBoundingClientRect().top-
          (scroller===dialog?68:20)
        article.focus({preventScroll:true})
      }
      menu.append(tab)
      return tab
    })
    function highlight(){
      const top=article.getBoundingClientRect().top
      const scroller=getComputedStyle(article).overflowY==='auto'?article:dialog
      let active=0
      headings.forEach((heading,i)=>{
        if(heading.getBoundingClientRect().top<Math.max(top,dialog.getBoundingClientRect().top)+90)active=i
      })
      if(scroller.scrollHeight-scroller.scrollTop<=scroller.clientHeight+1)active=tabs.length-1
      tabs.forEach((tab,i)=>tab.setAttribute('aria-current',String(i===active)))
    }
    article.onscroll=dialog.onscroll=highlight
    highlight()
  }
  open.onclick=()=>{
    dialog.showModal()
    if(!article.childElementCount)populate()
    dialog.scrollTop=article.scrollTop=0
  }
  dialog.querySelector<HTMLButtonElement>('#profile-close')!.onclick=()=>dialog.close()
  dialog.onclose=()=>{
    if(settings.getAttribute('aria-expanded')!=='true')settings.click()
    open.focus({preventScroll:true})
  }
  document.addEventListener('keydown',event=>{
    if(dialog.open)event.stopImmediatePropagation()
  },true)
}
