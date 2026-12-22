// aspetto scelto su questo dispositivo, applicato prima del primo disegno (niente lampo di colori).
// Modo: auto (segue il sistema), light, dark; tonalità facoltativa (aika-tinta = colore, oppure «none»).
// Con la tonalità il chiaro diventa «pastello» e lo scuro «notte».
try{var L=localStorage,k=L.getItem('aika-skin')||'auto',c=L.getItem('aika-tinta');
  if(!L.getItem('aika-skin2')){ // dai vecchi temi: pastello e scuro a colori tengono la tinta, gli altri no
    if(k==='pastello')k='light';else if(k==='notte')k='dark';else{if(k==='grafite')k='dark';c='none'}
    L.setItem('aika-skin',k);if(c)L.setItem('aika-tinta',c);L.setItem('aika-skin2','1')}
  var t=c&&c!=='none'&&/^#[0-9a-f]{3,8}$/i.test(c),d=k==='dark'||(k==='auto'&&matchMedia('(prefers-color-scheme: dark)').matches),r=document.documentElement;
  if(t){r.style.setProperty('--tint',c);r.dataset.theme=d?'notte':'pastello'}else if(k!=='auto')r.dataset.theme=k}catch(e){}
try{if(localStorage.getItem('aika-stile')==='secco')document.documentElement.dataset.stile='secco'}catch(e){}
