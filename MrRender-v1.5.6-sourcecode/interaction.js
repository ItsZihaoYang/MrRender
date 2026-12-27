'use strict';
function downloadTable(type,index,data){
    const cell=v=>'"'+String(v).replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"';
    const a=document.createElement('a');
    a.download='MrRender-'+type+'-'+index+'.csv';
    a.href=URL.createObjectURL(new Blob(['\uFEFF'+data.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
const interactions=(()=>{
  const panel=$('interactionPanel'),tab=$('interactionTab'),canvas=$('contactPreview');
  const empty=()=>({title:'',groups:[]});
  let tunnelMode=false,runs=[],run,partners=[empty(),empty()],focus=-1,filter='',query='',limit=40,split=false;
  const point=g=>({kind:g.ids.length===1?'atom':'center',groups:[g]});
  const center=g=>evaluatePoint(point(g)).center;
  const path=r=>!r.b?[r.a]:r.w?[r.a,r.w,r.b]:[r.a,r.b];
  const distance=r=>[r.d,r.d2].filter(Number.isFinite).map(x=>x.toFixed(2)).join(' / ')+' Å';
  const name=g=>{
    const o=objectById(g.oid),a=o.comp.structure.getAtomProxy(g.ids[0]);
    return (objects.length>1?(objects.indexOf(o)+1)+'/':'')+(a.chainname||'–')+' '+a.resname+a.resno+(a.inscode||'')+' '+(g.ids.length>1?'π':a.atomname);
  };
  const caption=r=>path(r).map(name).join(' · ');
  function validate(list,pool){
    check(Array.isArray(list));
    return list.map(doc=>{
      check(Array.isArray(doc.partners)&&doc.partners.length===2&&Array.isArray(doc.rows)&&Array.isArray(doc.selected));
      const partners=doc.partners.map(p=>{
        check(typeof p.title==='string'&&p.title.length<=512&&p.groups.length);
        return {title:p.title,groups:checkedGroups(p.groups,pool)};
      });
      const sets=partners.map(p=>new Map(p.groups.map(g=>[g.oid,new Set(g.ids)])));
      const ids=[...new Set(partners.flatMap(p=>p.groups.map(g=>g.oid)))];
      check(Array.isArray(doc.pose)&&doc.pose.length===ids.length);
      const pose=doc.pose.map((t,i)=>{check(t.oid===ids[i]);checkRigid(t.matrix);return {oid:t.oid,matrix:t.matrix};});
      const site=(g,k)=>{
        check(g.ids.length>=1&&g.ids.length<=6&&g.ids.every(i=>sets[k].get(g.oid)?.has(i)));
        return {oid:g.oid,ids:g.ids};
      };
      const rows=doc.rows.map(({type,a,b,d,w,d2,why})=>{
        check(Object.hasOwn(contactKinds,type)&&Number.isFinite(d)&&d>0&&typeof why==='string'&&why.length<=300);
        const row={type,a:site(a,0),b:site(b,1),d,why};
        if(type==='water'){
          check(ids.includes(w.oid)&&w.ids.length===1&&Number.isFinite(d2)&&d2>0);
          row.w=checkedGroups([w],pool)[0];row.d2=d2;
        }
        return row;
      });
      const selected=[...new Set(doc.selected)];
      check(selected.every(i=>inRange(i,0,rows.length-1)));
      return {partners,pose,rows,selected};
    });
  }
  function currentPose(sides){
    const ids=[...new Set(sides.flatMap(p=>p.groups.map(g=>g.oid)))];
    const inverse=objectById(ids[0]).comp.matrix.clone().invert();
    return ids.map(oid=>({oid,matrix:inverse.clone().multiply(objectById(oid).comp.matrix).toArray()}));
  }
  function stale(){
    return run&&currentPose(run.partners).some(({matrix},i)=>matrix.some((x,j)=>Math.abs(x-run.pose[i].matrix[j])>1e-6));
  }
  function selectRun(item){
    run=item;filter=query='';focus=-1;limit=40;
    partners=item?structuredClone(item.partners):[empty(),empty()];
  }
  function reset(list,index){runs=list;selectRun(runs[inRange(index,0,runs.length-1)?index:runs.length-1]);canvas.hidden=true;}
  function removeObject(id){
    const uses=p=>p.groups.some(g=>g.oid===id);
    runs=runs.filter(t=>!t.partners.some(uses));
    if(run&&!runs.includes(run))selectRun(runs.at(-1));
    if(partners.some(uses))partners=[empty(),empty()];
    focus=-1;canvas.hidden=true;
  }
  function hide(){
    tab.setAttribute('aria-pressed','false');
    $('computeChoice').hidden=panel.hidden=canvas.hidden=true;focus=-1;
  }
  function preview(){
    if(tunnelMode)return tunnels.preview(canvas);
    const r=run?.rows[focus];
    canvas.hidden=panel.hidden||!r||!!beforeExport||wholeMode||workView!==mainView||stale();
    if(canvas.hidden)return;
    const v=stage.viewer,ctx=clearCanvas(canvas,v.width,v.height),project=projection();
    const pts=path(r).map(g=>project(center(g)));
    ctx.save();ctx.lineJoin='round';ctx.lineCap='round';
    for(const [color,width] of [['#ffffffed',6],[contactKinds[r.type][1],3]]){
      ctx.strokeStyle=color;ctx.lineWidth=width;
      ctx.beginPath();for(const p of pts)ctx.lineTo(...p);ctx.stroke();
      for(const p of pts){ctx.beginPath();ctx.arc(...p,8,0,Math.PI*2);ctx.stroke();}
    }
    ctx.restore();
  }
  function available(){
    const items=[];
    if(picked.size)items.push({title:'Current selection',groups:selectionGroups(),kind:'Canvas'});
    for(const [i,o] of objects.entries()){
      const prefix=objects.length>1?(i+1)+' / ':'';
      const add=(title,ids,kind)=>items.push({title:prefix+title,groups:[{oid:o.id,ids}],kind:kind+' · '+o.name});
      for(const l of o.data.layers)if(isChain(l)||l.kind==='extra')
        add(l.label,l.sele.slice(1).split(',').map(Number),l.kind==='extra'?'Selection':names[l.kind]);
      const ligands=new Map();
      o.comp.structure.eachAtom(a=>{
        if(a.modelIndex!==o.model||a.isWater()||a.isProtein()||a.isNucleic())return;
        const key=a.residueIndex;
        if(!ligands.has(key))ligands.set(key,{title:a.resname+a.resno+(a.inscode||'')+' · '+(a.chainname||'–'),ids:[],kind:names[byKind(a)]});
        ligands.get(key).ids.push(a.index);
      });
      for(const l of ligands.values())add(l.title,l.ids,l.kind);
      add(o.name+' · All',o.data.layers.filter(l=>l.kind!=='extra'&&l.kind!=='water').flatMap(l=>l.sele.slice(1).split(',').map(Number)),'Object');
    }
    return items;
  }
  function defaults(){
    const list=available().filter(t=>!t.kind.startsWith('Object')&&t.kind!=='Canvas'&&!t.kind.startsWith('Selection'));
    const a=list.find(t=>t.kind.startsWith('Protein'))||list[0];
    const b=list.find(t=>t!==a&&t.kind.startsWith('Ligands'))||list.find(t=>t!==a);
    partners=[a||empty(),b||empty()].map(({title,groups})=>({title:title.slice(0,512),groups}));
  }
  function picker(k){
    const items=available(),orig=partners[k];
    const same=t=>t.title===orig.title&&JSON.stringify(t.groups)===JSON.stringify(orig.groups);
    if(orig.groups.length&&!items.some(same))items.unshift({...orig,kind:'Previous set'});
    const checked=new Set();
    modal('Choose partner '+(k?'B':'A'),'<input id="partnerSearch" type="search" placeholder="Find a chain, ligand or selection" aria-label="Search partners"><div id="partnerList"></div><div class="line"><button id="clearPartners">Clear</button><span id="partnerCount"></span></div><button class="primary" id="usePartners">Use selection</button>','partnerDialog');
    const list=$('partnerList'),field=$('partnerSearch');
    const merge=()=>{
      const grouped=new Map();
      for(const i of checked)for(const g of items[i].groups){
        if(!grouped.has(g.oid))grouped.set(g.oid,new Set());
        for(const n of g.ids)grouped.get(g.oid).add(n);
      }
      return [...grouped].map(([oid,set])=>({oid,ids:[...set].sort((a,b)=>a-b)}));
    };
    const count=()=>{
      $('partnerCount').textContent=nf(atomCountOf(merge()))+' atoms';
      $('usePartners').disabled=!checked.size;
    };
    const draw=()=>{
      const text=field.value.toLowerCase().trim();
      list.innerHTML=items.map((t,i)=>(t.title+' '+t.kind).toLowerCase().includes(text)?
        '<label><input type="checkbox" value="'+i+'" '+(checked.has(i)?'checked':'')+'><span>'+esc(t.title)+'<small>'+esc(t.kind)+'</small></span><small>'+nf(atomCountOf(t.groups))+'</small></label>':'').join('')||'<p>No matching partners</p>';
      count();
    };
    field.oninput=draw;
    list.onchange=e=>{const c=e.target;checked[c.checked?'add':'delete'](+c.value);count();};
    on('clearPartners',()=>{checked.clear();draw();});
    on('usePartners',()=>{
      const title=[...checked].map(i=>items[i].title).join(' + ').slice(0,512);
      partners[k]={title,groups:merge()};
      $('modal').close();focus=-1;refresh();
    });
    draw();field.focus();
  }
  function analyze(sides){
    try{
      const rows=contactScan(sides.map(p=>p.groups),objects);
      const item={partners:structuredClone(sides),pose:currentPose(sides),rows,selected:[]};
      runs.push(item);selectRun(item);dirty=true;refresh();panel.scrollTop=0;
    }catch(err){notify(err.message);}
  }
  function csv(){
    const siteText=g=>objectById(g.oid).name+' / '+name(g)+' / indices '+g.ids.join(' ');
    const data=[['Candidates','Partner A','Partner B','Site A','Site B','Water','Distance 1 (Å)','Distance 2 (Å)','Evidence','Selection','Status']];
    const selected=new Set(run.selected),status=stale()?'Outdated':'Snapshot';
    for(const [i,r] of run.rows.entries())data.push([contactKinds[r.type][0],...run.partners.map(t=>t.title),siteText(r.a),siteText(r.b),r.w?siteText(r.w):'',r.d.toFixed(4),r.w?r.d2.toFixed(4):'',r.why,selected.has(i)?'Yes':'No',status]);
    downloadTable('interaction',runs.indexOf(run)+1,data);
  }
  function refresh(){
    if(panel.hidden)return;
    if(workView!==mainView){
      canvas.hidden=true;
      panel.innerHTML='<h3>Computation</h3><p>Run calculations on the main canvas. Your detail edits stay in this view.</p><button class="soft" id="iMain">Return to main canvas</button>';
      on('iMain',()=>chooseView(mainView));return;
    }
    if(tunnelMode)return tunnels.refresh();
    if(!partners.some(p=>p.groups.length))defaults();
    const old=stale(),count=run?.rows.length||0;
    const titles=partners.map(p=>p.title||'Choose partner');
    const namesById=Object.fromEntries(runs.map((t,i)=>[i,(i+1)+' · '+t.partners.map(p=>p.title).join(' × ')]));
    const choices={'':'All types'};
    for(const [key,[name]] of Object.entries(contactKinds)){
      const n=run?.rows.filter(r=>r.type===key).length;
      if(n)choices[key]=name+' ('+n+')';
    }
    panel.innerHTML='<section><div class="line"><h3>Partners</h3><button id="iInfo" title="Screening rules">How it works</button></div>'+
      titles.map((title,i)=>'<button class="partner" id="partner'+i+'" title="'+esc(title)+'"><b>'+('AB'[i])+'</b><span class="ellipsis">'+esc(title)+'</span><small>'+nf(atomCountOf(partners[i].groups))+'</small>'+icon('down')+'</button>').join('')+
      '<button id="analyze" class="'+(run?'soft':'primary')+'">'+(run?'New analysis':'Analyze')+'</button></section>'+
      (!run?'<section><h3>Contact types</h3><div class="iLegend">'+Object.values(contactKinds).map(([label,c])=>'<span><i style="--dot:'+c+'"></i>'+label+'</span>').join('')+'</div><p>Geometric candidates only. Hydrogen positions, charges and ring types may be uncertain.</p></section>':
      '<section><div class="line"><h3>Candidates · '+count+'</h3><button id="iCSV">Export CSV</button></div>'+
      '<div class="iBar"><select aria-label="Analysis history" id="iHistory">'+options(namesById,String(runs.indexOf(run)))+'</select><button id="iDelete" title="Delete analysis">'+icon('delete')+'</button></div>'+
      (old?'<div class="iAlert">Positions changed. Results are outdated.<button id="iAgain" class="soft">Reanalyze</button></div>':'')+
      (count?'<div class="iBar"><select id="iType" aria-label="Filter by contact type">'+options(choices,filter)+'</select><input type="search" id="iQuery" aria-label="Filter sites" placeholder="Residue" value="'+esc(query)+'"></div>'+
      '<div class="line"><button id="iAll">Select filtered</button><span id="iCount"></span><button id="iClear">Clear</button></div><div id="iList"></div>'+
      '<div class="iBar"><select id="iSplit" aria-label="Detail layout">'+options({one:'One detail',regions:'By region'},split?'regions':'one')+'</select><button class="primary" id="iCreate">Create detail</button></div>':
      '<p>No candidates found. Check the partners and their relative positions.</p>')+'</section>');
    for(const i of [0,1])on('partner'+i,()=>picker(i));
    $('analyze').disabled=partners.some(p=>!p.groups.length);
    on('analyze',()=>analyze(partners));
    on('iInfo',()=>modal('Interaction screening','<p>Choose two non-overlapping sets. Partners may include hidden atoms. For a canvas selection, use Select first, then choose Current selection. Separate files must already share a coordinate system.</p>'+
      '<h3>Geometric candidates</h3><p>MrRender uses static coordinates, nearby atoms and inferred connectivity. It does not add H atoms, assign protonation, dock molecules or estimate affinity. Missing atoms, bond orders, alternate sites and ionization can affect results. Select a row for its evidence.</p>'+
      '<p>Polar contacts use donor and acceptor environments. Water bridges require an explicit water oxygen. Salt bridges and hydrophobic contacts keep the nearest qualifying pair per residue pair. Ring sites use the center of a planar cycle. Distances are in Å.</p>'+
      '<h3>Create detail</h3><p>Check the rows you want. One detail groups them in one view. By region separates distant contacts. Use M to edit labels and distances and D to reposition the frames. Export CSV includes all rows in this analysis.</p>'));
    preview();
    if(!run)return;
    $('iHistory').onchange=e=>{selectRun(runs[+e.target.value]);refresh();};
    on('iCSV',csv);
    on('iDelete',()=>{
      modal('Delete analysis?','<p>Existing detail views and measurements will stay in your project.</p><button id="iConfirm" class="primary">Delete analysis</button>');
      on('iConfirm',()=>{$('modal').close();runs.splice(runs.indexOf(run),1);selectRun(runs.at(-1));dirty=true;refresh();});
    });
    if(old)on('iAgain',()=>analyze(run.partners));
    if(!count)return;
    const list=$('iList'),chosen=new Set(run.selected);
    let matches=[];
    const update=()=>{
      $('iCount').textContent=chosen.size+' selected';
      $('iCreate').disabled=!chosen.size||old;
      $('iAll').disabled=!matches.length;
      $('iClear').disabled=!chosen.size;
    };
    const draw=()=>{
      const text=query.toUpperCase().trim();
      matches=[];
      run.rows.forEach((r,i)=>{if((!filter||r.type===filter)&&(!text||caption(r).toUpperCase().includes(text)))matches.push(i);});
      if(!matches.includes(focus))focus=-1;
      list.innerHTML=matches.slice(0,limit).map(i=>{
        const r=run.rows[i],[label,color]=contactKinds[r.type];
        return '<div class="iRow '+(focus===i?'current':'')+'" data-index="'+i+'"><input aria-label="Include candidate '+(i+1)+'" type="checkbox" '+(chosen.has(i)?'checked':'')+'><button title="'+esc(r.why)+'"><span><i style="--dot:'+color+'"></i>'+label+'<strong>'+distance(r)+'</strong></span><small>'+esc(caption(r))+'</small>'+(i===focus?'<small>'+esc(r.why)+'</small>':'')+'</button></div>';
      }).join('')||(matches.length?'':'<p>No matching candidates</p>');
      if(matches.length>limit)list.insertAdjacentHTML('beforeend','<button id="iMore">Show more · '+(matches.length-limit)+'</button>');
      update();preview();
    };
    const save=()=>{run.selected=[...chosen].sort((a,b)=>a-b);dirty=true;update();};
    list.onchange=e=>{chosen[e.target.checked?'add':'delete'](+e.target.parentElement.dataset.index);save();};
    list.onclick=e=>{
      if(e.target.id==='iMore'){limit+=40;draw();return;}
      const row=e.target.closest('.iRow');
      if(!row||e.target.tagName==='INPUT')return;
      const i=+row.dataset.index;focus=focus===i?-1:i;draw();
    };
    $('iQuery').oninput=e=>{query=e.target.value;limit=40;draw();list.scrollTop=0;};
    $('iType').onchange=e=>{filter=e.target.value;limit=40;draw();list.scrollTop=0;};
    $('iSplit').onchange=e=>split=e.target.value==='regions';
    on('iClear',()=>{chosen.clear();save();draw();});
    on('iAll',()=>{for(const i of matches)chosen.add(i);save();draw();});
    on('iCreate',()=>create(run.selected.map(i=>run.rows[i])));
    draw();
  }
  let pending=false;
  function moved(){
    if(!panel.hidden&&!pending){
      pending=true;
      requestAnimationFrame(()=>{pending=false;if(workView!==mainView||panel.hidden)return;if(tunnelMode?!!$('tAgain')!==tunnels.stale():run&&!!$('iAgain')!==!!stale())refresh();});
    }
  }
  function showMode(tunnel){
    tunnelMode=tunnel;
    $('contactsTab').setAttribute('aria-pressed',String(!tunnel));
    $('tunnelsTab').setAttribute('aria-pressed',String(tunnel));
    $('computeChoice').hidden=false;
    panel.scrollTop=0;refresh();
  }
  on('contactsTab',()=>showMode(false));
  on('tunnelsTab',()=>showMode(true));
  on('interactionTab',()=>{
    setTab(false);chooseView(mainView);
    $('lookPanel').hidden=true;$('lookTab').setAttribute('aria-pressed','false');
    panel.hidden=false;tab.setAttribute('aria-pressed','true');
    showMode(false);
  });
  // Connected components of nearby contact midpoints in world space.
  function regions(rows){
    if(!split)return [rows];
    const bins=new Map(),parent=rows.map((r,i)=>i);
    function root(i){while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;}
    rows.forEach((r,i)=>{
      const p=center(r.a).lerp(center(r.b),.5),[x,y,z]=p.toArray().map(v=>Math.floor(v/10));
      for(let u=x-1;u<=x+1;u++)for(let v=y-1;v<=y+1;v++)for(let w=z-1;w<=z+1;w++)
        for(const t of bins.get([u,v,w].join())||[])if(t.p.distanceToSquared(p)<=100)parent[root(i)]=root(t.i);
      const key=[x,y,z].join();if(!bins.has(key))bins.set(key,[]);bins.get(key).push({i,p});
    });
    const result=new Map();
    rows.forEach((r,i)=>{const k=root(i);if(!result.has(k))result.set(k,[]);result.get(k).push(r);});
    return [...result.values()];
  }
  // Read the original layers once, before fading the context and adding sticks.
  // A later visible selection takes precedence over earlier overlapping ones.
  function siteColors(rows){
    const wanted=new Map(),colors=new Map();
    for(const row of rows)for(const {oid,ids} of path(row)){
      if(!wanted.has(oid))wanted.set(oid,new Set());
      for(const i of ids)wanted.get(oid).add(i);
    }
    for(const [oid,ids] of wanted){
      const byAtom=new Map();
      colors.set(oid,byAtom);
      const o=objectById(oid);
      o.data.layers.forEach((layer,order)=>{
        const extra=layer.kind==='extra';
        if(extra&&(layer.pocket||!o.visible||!hasVisibleRep(layer)))return;
        const reps=['Cartoon','Surface','Mesh','Stick','Sphere','Dot'].map(k=>layer.reps[k]).filter(Boolean);
        const rep=reps.find(r=>r.enabled&&r.opacity>0)||reps.find(r=>r.enabled)||reps[0];
        const tone={color:rep.color,ink:darkestTone(rep.color),rank:extra?order+1:0};
        for(const token of layer.sele.slice(1).split(',')){
          const i=Number(token);
          if(ids.has(i)&&(!byAtom.has(i)||extra))byAtom.set(i,tone);
        }
      });
    }
    return ({oid,ids})=>{
      let best;
      for(const i of ids){
        const tone=colors.get(oid).get(i);
        if(tone&&(!best||tone.rank>best.rank))best=tone;
      }
      return best;
    };
  }
  function contextLayers(o){
    return saveObject(o).layers.filter(l=>!l.pocket).map(layer=>{
      const reps={};
      for(const [key,source] of Object.entries(layer.reps)){
        const rep={...source};
        if(key==='Stick'){
          rep.scheme='element';
          rep.enabled=false;
        }else if(rep.enabled){
          rep.opacity=Math.min(rep.opacity,key==='Surface'?12:key==='Mesh'?24:16);
        }
        reps[key]=rep;
      }
      return {...layer,reps,visible:o.visible&&layer.visible&&Object.values(reps).some(r=>r.enabled&&r.opacity)};
    });
  }
  function pocketLayers(o,items){
    const s=o.comp.structure,a=s.getAtomProxy();
    const tone=siteColors(items.map(r=>({a:{oid:o.id,ids:r.ids}})));
    let n=o.data.layers.length;
    return items.map(item=>{
      const residues=new Map(),ids=[],colors=new Map();
      for(const id of item.ids){
        a.index=id;
        const tint=tone({oid:o.id,ids:[id]});
        if((residues.get(a.residueIndex)?.rank??-1)<tint.rank)residues.set(a.residueIndex,tint);
      }
      let backbone=0;
      for(const [index,{color}] of residues){
        const r=s.getResidueProxy(index);
        if(!colors.has(color))colors.set(color,[]);
        for(let i=r.atomOffset;i<r.atomOffset+r.atomCount;i++){
          ids.push(i);colors.get(color).push(i);a.index=i;
          if(a.atomname==='CA')backbone++;
        }
      }
      const sele=indices=>'@'+indices.sort((a,b)=>a-b).join(',');
      const tints=[...colors].map(([color,indices])=>({color,sele:sele(indices)}));
      while(o.data.layers.some(l=>l.id==='extra'+n))n++;
      const pocket={center:item.center,points:item.path,tints,style:defaultPathStyle()};
      return {id:'extra'+n++,kind:'extra',label:'Pocket '+item.number,visible:true,ordinal:0,
        count:ids.length,canCartoon:backbone>=2,sele:sele(ids),pocket,
        reps:{Mesh:{enabled:true,color:tints[0].color,scheme:'chain',size:100,opacity:100}}};
    });
  }
  function addPockets(items){
    if(!items.length||workView!==mainView)return;
    const o=objectById(items[0].oid);
    const layers=pocketLayers(o,items),added=[];
    let first;
    for(const l of layers){
      const old=o.data.layers.find(x=>x.pocket&&x.sele===l.sele&&
        x.pocket.center.join()===l.pocket.center.join()&&JSON.stringify(x.pocket.points)===JSON.stringify(l.pocket.points));
      first??=old||l;
      if(!old)added.push(l);
    }
    if(added.length)record();
    activate(o);
    state.layers.push(...added);
    folded.delete('extra');selected=first.id;state.edit=first.reps.Mesh?.enabled?'Mesh':firstStyle(first);
    setTab(false);window.refresh();
    $('layers').querySelector('[data-layer="'+selected+'"]')?.scrollIntoView({block:'nearest'});
    notify(added.length?added.length+' added to Main canvas':'Pocket already on Main canvas');
  }
  function makeView(rows,pockets){
    const residues=new Map(),notes=[],labels=[],atoms=[],used=new Set();
    let wall;
    if(pockets){
      const o=objectById(pockets[0].oid),a=o.comp.structure.getAtomProxy();
      used.add(o.id);
      wall=pocketLayers(o,pockets);
      for(const l of wall)for(const token of l.sele.slice(1).split(',')){
        a.index=+token;
        if(a.element!=='H'&&a.element!=='D')atoms.push(a.positionToVector3().applyMatrix4(o.comp.matrix));
      }
      for(const r of pockets)for(const p of r.path)atoms.push(vec(...p).applyMatrix4(o.comp.matrix));
    }
    const tone=siteColors(rows);
    const project=projection();
    for(const r of rows){
      const sites=path(r);
      for(const g of sites){
        const o=objectById(g.oid),s=o.comp.structure,t=s.getAtomProxy(g.ids[0]),key=o.id+':'+t.residueIndex;
        const tint=tone(g);
        if(residues.has(key)){
          const existing=residues.get(key);
          if(tint.rank>existing.tint.rank)existing.tint=tint;
          continue;
        }
        const rp=s.getResidueProxy(t.residueIndex),ids=[];
        const protein=t.isProtein(),water=t.isWater();
        const title=(protein?t.resname[0]+t.resname.slice(1).toLowerCase():t.resname)+t.resno+(t.inscode||'');
        const atom=s.getAtomProxy();
        for(let i=rp.atomOffset;i<rp.atomOffset+rp.atomCount;i++){
          atom.index=i;ids.push(i);
          if(!['H','D'].includes(atom.element))atoms.push(atom.positionToVector3().applyMatrix4(o.comp.matrix));
        }
        residues.set(key,{oid:o.id,ids,title,chain:t.chainname,water,protein,tint});
        used.add(o.id);
      }
      for(let j=1;j<sites.length;j++){
        const style=defaultStyle(),color=contactKinds[r.type][1];
        Object.assign(style.line,{color,size:3});
        // Water-bridge segments share partner A's text color, but each marker
        // follows its own site, including the intermediate water.
        const ink=tone(r.a).ink;
        Object.assign(style.text,{font:'Times New Roman',size:25,color:ink});
        const a=point(sites[j-1]),b=point(sites[j]);
        for(const k of ['atom','center'])Object.assign(style[k],{size:4,color:ink,shape:'Disc'});
        const ca=tone(sites[j-1]).ink,cb=tone(sites[j]).ink;
        style[a.kind].color=ca;
        if(a.kind!==b.kind)style[b.kind].color=cb;
        else if(ca!==cb)style[b.kind].colorB=cb;
        notes.push({id:nextMeasure++,metric:'distance',visible:true,a,b,style});
      }
    }
    const all=[...residues.values()];
    for(const info of all){
      if(info.water)continue;
      const {oid,ids,title,chain}=info;
      const dup=all.filter(t=>t.title===title);
      const prefix=dup.length>1?(dup.filter(t=>t.chain===chain).length>1?objects.indexOf(objectById(oid))+1+'/':'')+(chain||'–')+' ':'';
      labels.push({id:nextLabel++,level:'residue',text:prefix+title,visible:true,point:point({oid,ids}),
        style:{text:{...defaultStyle().text,color:info.tint.ink,size:26,italic:info.protein,font:'Times New Roman'}}});
    }
    const anchor=vec();
    for(const p of atoms)anchor.add(p);anchor.divideScalar(atoms.length);
    const [x,y]=project(anchor);
    let halfW=32,halfH=26;
    for(const p of atoms){
      const [u,v]=project(p);halfW=Math.max(halfW,Math.abs(u-x)*1.22);halfH=Math.max(halfH,Math.abs(v-y)*1.22);
    }
    halfW=Math.max(halfW,halfH*1.1);halfH=Math.max(halfH,halfW*.68);
    const r={x:x-halfW,y:y-halfH,w:2*halfW,h:2*halfH};
    if(![r.x,r.y,r.w,r.h].every(Number.isFinite))throw Error('Bring the region into view first.');
    const layout=newDetailLayout(r);layout.anchor=anchor.toArray();
    layout.style.source.shape='Dashed';layout.style.source.radius=5;
    const doc=sceneDocument(),docs=[doc,...doc.others].filter(d=>used.has(d.oid)).map(t=>{
      const o=objectById(t.oid),rs=all.filter(z=>z.oid===t.oid);
      if(pockets){
        const hidden=t.layers.filter(l=>!l.pocket).map(l=>({...l,visible:false}));
        return {...t,bg:'#ffffff',transparent:false,personal:'',layers:hidden.concat(wall),selected:wall[0].id,edit:'Mesh',shown:true};
      }
      const rep=(color,size,opacity=100,scheme='custom')=>({enabled:true,color,size,opacity,scheme});
      const layers=contextLayers(o);
      const metalIds=rows.filter(r=>r.type==='metal').flatMap(r=>[r.a,r.b]).filter(g=>g.oid===o.id&&
        !['N','O','S'].includes(o.comp.structure.getAtomProxy(g.ids[0]).element.toUpperCase())).map(g=>g.ids[0]);
      const featured=rs.filter(z=>z.ids.length>1&&!z.water).flatMap(z=>z.ids);
      const small=rs.filter(z=>z.ids.length===1||z.water);
      let next=layers.length;
      const add=(ids,label,reps)=>{
        while(layers.some(l=>l.id==='extra'+next))next++;
        layers.push({id:'extra'+next++,label,sele:'@'+ids.sort((a,b)=>a-b).join(','),visible:true,reps});
      };
      const embedded=[...new Set(metalIds.filter(i=>!small.some(z=>z.ids.includes(i))))];
      function spheres(sites,label,size){
        const groups=new Map();
        for(const {ids,tint:{color}} of sites){
          if(!groups.has(color))groups.set(color,[]);
          groups.get(color).push(...ids);
        }
        for(const [color,indices] of groups)add(indices,label,{Sphere:rep(color,size)});
      }
      spheres(embedded.map(i=>({ids:[i],tint:tone({oid:o.id,ids:[i]})})),'Metal sites',34);
      spheres(small,'Waters and ions',32);
      if(featured.length)add(featured,'Interacting residues',{Stick:rep(rs[0].tint.color,95,100,'element')});
      return {...saveObject(o),bg:'#ffffff',transparent:false,personal:'',layers,selected:layers.at(-1).id,edit:featured.length?'Stick':'Sphere',shown:true};
    });
    const data={...doc,...docs[0],others:docs.slice(1),selection:[],labels,measurements:notes};
    const plan=checkDetails([{layout,data}],objects,doc.output)[0];
    const view=mountDetail(plan);
    reframe(view);
    if(pockets)return view;
    // Position text in short-side units, identical to the existing annotation editor.
    const unit=600/Math.min(r.w,r.h),occupied=[];
    const dots=atoms.map(p=>{const [u,v]=project(p);return [(u-x)*unit,(v-y)*unit];});
    function place(pos,text,style,isName){
      const [u,v]=project(pos),w=text.length*style.size*.54+14,h=style.size+9;
      const ox=(u-x)*unit,oy=(v-y)*unit;
      let best;
      for(const radius of isName?[54,84,120,160,206]:[24,52,86,125]){
        for(let n=0;n<12;n++){
          const angle=n*Math.PI/6,dx=Math.round(radius*Math.cos(angle)),dy=Math.round(radius*Math.sin(angle));
          const px=ox+dx,py=oy+dy;
          const clipping=Math.max(0,Math.abs(px)+w/2-halfW*unit+8)+Math.max(0,Math.abs(py)+h/2-halfH*unit+8);
          const collisions=occupied.some(t=>Math.abs(t.px-px)<(w+t.w)/2&&Math.abs(t.py-py)<(h+t.h)/2);
          const obstructs=dots.some(([u,v])=>Math.abs(px-u)<w/2+9&&Math.abs(py-v)<h/2+9);
          const score=clipping*1000+collisions*500+(obstructs?180:0)+radius-(isName?Math.hypot(px,py)*.8:Math.abs(dy)*.4);
          if(!best||score<best.score)best={px,py,dx,dy,score,w,h};
        }
      }
      occupied.push(best);style.x=best.dx;style.y=best.dy;
    }
    for(const m of view.measurements)place(evaluatePoint(m.a).center.clone().lerp(evaluatePoint(m.b).center,.5),'0.00 Å',m.style.text,false);
    for(const l of view.labels)place(evaluatePoint(l.point).center,l.text,l.style.text,true);
    return view;
  }
  function create(rows){
    if(!rows.length||stale()||workView!==mainView)return;
    buildViews(regions(rows),false);
  }
  function buildViews(batches,pocket){
    if(workView!==mainView)return;
    if(insets.length+batches.length>10)return notify('Too many simultaneous canvases. Select fewer regions or use One detail.');
    setSpin(false);toolMode('rotate');
    const prior=insets.slice();
    try{
      const views=batches.map(batch=>pocket?makeView([],batch):makeView(batch));
      dirty=true;focus=-1;
      $('detailTab').click();chooseView(views[0]);updateDetails();paintFrames();
      notify(views.length+' detail '+(views.length===1?'view':'views')+(pocket?' created · Show arrows in Candidate paths':' created · Edit labels and distances in M'));
    }catch(err){
      for(const d of insets.slice())if(!prior.includes(d))discardDetail(d);
      paintFrames();notify(err.message);console.error(err);
    }
  }
  return {addPockets,createPockets:batches=>buildViews(batches,true),get runs(){return runs;},get index(){return runs.indexOf(run);},reset,removeObject,validate,hide,preview,refresh,moved};
})();
