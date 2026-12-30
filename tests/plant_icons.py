# -*- coding: utf-8 -*-
"""用花園裡的 3D 盆栽產生清單插圖（docs/plants/）。新增植物或改造型後重跑：python3 tests/plant_icons.py"""
import base64, os, time
from screenshots import ROOT, session

OUT = os.path.join(ROOT, 'plants')
JS = """while(!window.Care)await w(100);const T=await import('three'),{plantGroup}=await import('./models.js'),r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setSize(480,480);
const c=new T.PerspectiveCamera(20,1,.1,50),out={},small=document.createElement('canvas');small.width=small.height=160;const x=small.getContext('2d');x.imageSmoothingQuality='high';
for(const s of Care.SPECIES){const sc=new T.Scene(),sun=new T.DirectionalLight('#fff3d6',2.4),fill=new T.DirectionalLight('#fff4e4',.55);sun.position.set(-3,6,5);fill.position.set(4,3,2);
const g=plantGroup({id:s.name,form:s.form,color:s.color,pot:'M'});sc.add(new T.HemisphereLight('#fffaf0','#c0b088',1.7),sun,fill,g);
const b=new T.Box3();g.children.slice(0,2).forEach(m=>b.expandByObject(m));const m=b.getCenter(new T.Vector3()),z=b.getSize(new T.Vector3());c.position.set(m.x,m.y+1.7,m.z+Math.max(z.x,z.y,z.z)*3.05+.6);c.lookAt(m);r.render(sc,c);
x.clearRect(0,0,160,160);x.drawImage(r.domElement,0,0,160,160);out[s.form+'-'+s.color]=small.toDataURL('image/webp',.86).split(',')[1]}return out"""


def work(page, base):
    page('Page.navigate', url=base); time.sleep(2); os.makedirs(OUT, exist_ok=True); pics = page.js(JS)
    for name, data in pics.items(): open(os.path.join(OUT, name + '.webp'), 'wb').write(base64.b64decode(data))
    print(len(pics), '張')


session(work)
