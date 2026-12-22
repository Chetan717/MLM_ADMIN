import {useLayoutEffect,useRef,useState} from 'react';
import theme from './theme.css?raw';
import layout from './layout.css?raw';
import extra from './extra.css?raw';
import {connect} from './client.mjs';
import {mount} from './dashboard.mjs';

const shell='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MLMLIVE monitoring</title></head><body><div id="shell"></div></body></html>';
export default function Monitor({close}){
  const ref=useRef(null),exit=useRef(close);
  exit.current=close;
  const [doc,ready]=useState(null);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  useLayoutEffect(()=>{
    if(!doc?.getElementById('shell'))return;
    const style=doc.createElement('style');
    style.textContent=theme+layout+extra;
    doc.head.append(style);
    let unmount;
    try { unmount=mount(doc,connect(),()=>exit.current()); }
    catch {doc.getElementById('shell').textContent='Monitoring unavailable. Check your session. Press Escape to return.';}
    return ()=>{style.remove();unmount?.();};
  },[doc]);
  return <dialog aria-label="MLMLIVE monitoring" ref={ref} onCancel={e=>{e.preventDefault();close();}}
    style={{margin:0,border:0,padding:0,inset:0,width:'100%',height:'100%',maxHeight:'100%',maxWidth:'100%',overflow:'hidden'}}>
    <iframe title="MLMLIVE monitoring" srcDoc={shell} onLoad={e=>ready(e.currentTarget.contentDocument)}
      style={{display:'block',width:'100%',height:'100%',border:0}} />
  </dialog>;
}
