'use strict';
// Static, descriptive geometry for the coordinates already present in a scene.
// Sites use object-local atom indices, never PDB serials or screen coordinates.
// Nearest distinct Appearance swatches in OKLab. Saved measurements keep their own styles.
const contactTone=(name,index)=>families.find(f=>f.name===name).tones[index-1];
const contactKinds={
  hbond:['Hydrogen bond',contactTone('Petrol',5)],salt:['Salt bridge',contactTone('Rose',5)],
  metal:['Metal coordination',contactTone('Sienna',5)],stack:['π–π stacking',contactTone('Iris',5)],
  cation:['Cation–π',contactTone('Fig',4)],halogen:['Halogen bond',contactTone('Lagoon',5)],
  water:['Water bridge',contactTone('Petrol',4)],hydro:['Hydrophobic',contactTone('Olive',5)]
};
function contactScan(groups,pool){
  const sides=[[],[]],water=[],rings=[[],[]];
  const metals=new Set('ZN FE MG MN CO NI CU CD CA NA K HG SR'.split(' '));
  const site=a=>({oid:a.oid,ids:a.ids||[a.i]});
  const deg=(u,v)=>u.angleTo(v)*180/Math.PI;
  const angle=(a,b,c)=>deg(a.p.clone().sub(b.p),c.p.clone().sub(b.p));
  function classify(a){
    const {e,n,r,links}=a;
    a.h=links.filter(b=>b.e==='H'||b.e==='D');
    const heavy=links.filter(b=>!a.h.includes(b));
    a.metal=metals.has(e);
    a.polar=['N','O','S'].includes(e);
    const basic=(r==='LYS'&&n==='NZ')||(r==='ARG'&&/^N[HE]/.test(n));
    const acidic=(r==='ASP'&&/^OD/.test(n))||(r==='GLU'&&/^OE/.test(n))||n==='OXT';
    const acidLike=e==='O'&&heavy.length===1&&!a.h.length&&heavy.some(b=>
      ['C','P','S'].includes(b.e)&&b.links.filter(t=>t.e==='O'&&t.links.length===1).length>=2);
    a.sign=Math.sign(a.q)||(basic||e==='N'&&links.length===4?1:acidic||acidLike?-1:0);
    const amide=e==='N'&&heavy.some(b=>b.e==='C'&&b.links.some(t=>t.e==='O'&&t.links.length===1));
    a.accept=a.polar&&a.sign<=0&&(e!=='N'||(!amide&&links.length<4&&!(a.protein&&n==='N')));
    a.donor=a.polar&&a.sign>=0&&(a.h.length>0||(e==='N'&&heavy.length<4&&!(r==='PRO'&&n==='N'))||
      (e==='O'&&heavy.length<2&&(!a.protein||/^O[GH]/.test(n))&&!heavy.some(b=>b.links.some(t=>t!==a&&t.e==='N')&&b.e==='C'))||
      (e==='S'&&r==='CYS'));
    a.nonpolar=e==='C'&&links.length>0&&links.every(b=>['C','H','D'].includes(b.e));
  }
  // Find compact planar five- and six-membered cycles within a residue.
  // Bond lengths and planarity are proxies only. No aromaticity is assigned to the input.
  function cycles(atoms,k){
    const seen=new Set();
    const walk=(a,path)=>{
      for(const b of a.links){
        if(b===path[0]&&path.length>=5){
          const ids=path.map(t=>t.i).sort((u,v)=>u-v),key=ids.join(',');
          if(seen.has(key))continue;
          seen.add(key);
          const p=vec();for(const t of path)p.add(t.p);p.divideScalar(path.length);
          const normal=path[1].p.clone().sub(p).cross(path[0].p.clone().sub(p)).normalize();
          if(normal.lengthSq()<.9||path.some(t=>Math.abs(t.p.clone().sub(p).dot(normal))>.18))continue;
          const lengths=path.map((t,i)=>t.p.distanceTo(path[(i+1)%path.length].p));
          if(lengths.some(v=>v<1.14||v>1.85)||lengths.reduce((u,v)=>u+v,0)/path.length>1.48)continue;
          rings[k].push({...a,ids,p,normal});
        }else if(path.length<6&&b.i>path[0].i&&b.res===a.res&&b.side===k&&
            ['C','N','S','O'].includes(b.e)&&b.links.length>=2&&b.links.length<=4&&!path.includes(b))walk(b,[...path,b]);
      }
    };
    for(const a of atoms)if(a.side===k&&['C','N','S','O'].includes(a.e)&&a.links.length>=2&&a.links.length<=4)walk(a,[a]);
  }
  for(const o of pool){
    const selected=groups.map(g=>new Set(g.find(t=>t.oid===o.id)?.ids));
    if(selected.every(g=>!g.size))continue;
    const s=o.comp.structure, atoms=new Map(), best=new Map();
    s.eachAtom(t=>{
      if(t.modelIndex!==o.model)return;
      const key=t.residueIndex+':'+t.atomname;
      if(t.altloc){
        const old=best.get(key);
        if(old&&old.occ>=t.occupancy)return;
        if(old)atoms.delete(old.i);
        best.set(key,{i:t.index,occ:t.occupancy});
      }
      const i=t.index;
      if(selected[0].has(i)&&selected[1].has(i))throw Error('Partners overlap. Choose disjoint sets of atoms.');
      atoms.set(i,{i,oid:o.id,e:t.element.toUpperCase(),n:t.atomname,r:t.resname,
        res:o.id+':'+t.residueIndex,protein:t.isProtein(),water:t.isWater(),q:t.formalCharge||0,
        p:t.positionToVector3().applyMatrix4(o.comp.matrix),side:selected.findIndex(g=>g.has(i)),links:[]});
    });
    const ap=s.getAtomProxy(),adj=s.getAtomProxy();
    for(const a of atoms.values()){
      ap.index=a.i;
      ap.eachBondedAtom(t=>{const b=atoms.get(t.index);if(b)a.links.push(b);},adj);
    }
    for(const a of atoms.values()){
      if(a.water&&a.e==='O')water.push(a);
      if(a.side<0||a.water||a.e==='H'||a.e==='D')continue;
      classify(a);sides[a.side].push(a);
    }
    for(const k of [0,1])cycles(sides[k].filter(a=>a.oid===o.id),k);
  }
  if(sides.some(a=>!a.length))throw Error('Select non-water heavy atoms on both sides.');
  // Spatial bins avoid a Cartesian product over all atoms.
  function pairs(left,right,reach,visit){
    if(!left.length||!right.length)return;
    const grid=new Map(),bin=p=>p.toArray().map(v=>Math.floor(v/reach));
    for(const b of right){
      const key=bin(b.p).join();
      if(!grid.has(key))grid.set(key,[]);
      grid.get(key).push(b);
    }
    for(const a of left){
      const [x,y,z]=bin(a.p);
      for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
        const list=grid.get([i,j,k].join());if(!list)continue;
        for(const b of list){
          if(a.res===b.res)continue;
          const d=a.p.distanceTo(b.p);
          if(d>1.35&&d<=reach)visit(a,b,d);
        }
      }
    }
  }
  const rows=[],nearest=new Map();
  function add(type,a,b,d,why,w=null,d2=null){
    const row={type,a:site(a),b:site(b),d,why,...(w?{w:site(w),d2}:{})};
    if(type==='hydro'||type==='salt'){
      const key=[type,a.res,b.res].join();
      if(!nearest.has(key)||nearest.get(key).d>d)nearest.set(key,row);
    }else rows.push(row);
  }
  function hydrogen(d,a){
    if(!d.donor||!a.accept)return;
    if(d.h.length){
      const h=d.h.find(t=>t.p.distanceTo(a.p)<=2.6&&angle(d,t,a)>=120);
      if(h)return 'D–H···A '+Math.round(angle(d,h,a))+'° · explicit H';
    }else if(d.links.every(t=>angle(t,d,a)>=90))return 'Heavy-atom geometry · H position unknown';
  }
  function halogen(x,a){
    if(!['CL','BR','I'].includes(x.e)||!a.accept)return;
    const c=x.links.find(t=>t.e==='C');
    if(c&&angle(c,x,a)>=150)return 'C–X···A '+Math.round(angle(c,x,a))+'°';
  }
  pairs(sides[0],sides[1],4.5,(a,b,d)=>{
    if(a.metal||b.metal){
      const m=a.metal?a:b,t=m===a?b:a;
      const limit=['K','CA','NA','SR'].includes(m.e)?3.1:t.e==='S'?2.9:2.7;
      if(t.polar&&d<=limit)add('metal',a,b,d,m.e+' · '+t.e+' proximity');
      return;
    }
    if(a.links.includes(b)||a.links.some(t=>t.links.includes(b))||d<2.2)return;
    if(a.sign*b.sign<0&&d<=4.2)add('salt',a,b,d,a.q&&b.q?'Opposite formal charges':'Charge inferred from atom environment');
    else if(d<=3.5){
      const reason=hydrogen(a,b)||hydrogen(b,a);
      if(reason)add('hbond',a,b,d,reason);
    }
    if(d<=3.8){
      const reason=halogen(a,b)||halogen(b,a);
      if(reason)add('halogen',a,b,d,reason);
    }
    if(d>=3&&a.nonpolar&&b.nonpolar)add('hydro',a,b,d,'Nearest nonpolar C pair per residue pair');
  });
  const polar=sides.map(side=>side.filter(a=>a.donor||a.accept));
  const wet=new Map();
  pairs(polar[0],water,3.5,(a,w,d)=>{
    if(d<2.35)return;
    if(!wet.has(w))wet.set(w,[]);
    wet.get(w).push({a,d});
  });
  pairs([...wet.keys()],polar[1],3.5,(w,b,d2)=>{
    if(d2<2.35)return;
    for(const {a,d} of wet.get(w)){
      const bend=angle(a,w,b);
      if(a.res!==b.res&&bend>=70&&bend<=150)add('water',a,b,d,'Explicit water · A–O–B '+Math.round(bend)+'°',w,d2);
    }
  });
  const offset=(ring,t)=>t.p.clone().sub(ring.p).cross(ring.normal).length();
  pairs(rings[0],rings[1],5.8,(a,b,d)=>{
    const tilt=Math.acos(Math.min(1,Math.abs(a.normal.dot(b.normal))))*180/Math.PI;
    if(d>=3.1&&(tilt<=30||tilt>=60)&&Math.min(offset(a,b),offset(b,a))<=2.3)
      add('stack',a,b,d,'Ring centers · plane angle '+Math.round(tilt)+'° · aromaticity inferred');
  });
  for(const k of [0,1])pairs(rings[k],sides[1-k].filter(a=>a.sign>0&&!a.metal),6,(ring,ion,d)=>{
    if(d>=2.8&&offset(ring,ion)<2.3)add('cation',k?ion:ring,k?ring:ion,d,'Ring center · positive site · inferred ring');
  });
  const rank=Object.keys(contactKinds);
  return rows.concat([...nearest.values()]).sort((a,b)=>rank.indexOf(a.type)-rank.indexOf(b.type)||a.d-b.d);
}
