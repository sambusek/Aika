// aspetto scelto su questo dispositivo, applicato prima del primo disegno (niente lampo di colori)
try{var k=localStorage.getItem('aika-skin');if(k&&k!=='auto')document.documentElement.dataset.theme=k;var c=localStorage.getItem('aika-tinta');if(c&&/^#[0-9a-f]{3,8}$/i.test(c))document.documentElement.style.setProperty('--tint',c)}catch(e){}
