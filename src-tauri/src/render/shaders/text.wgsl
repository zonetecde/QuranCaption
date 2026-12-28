struct View {
    rect: vec4f,
    clip: vec4f,
    size: vec4f,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var masks: texture_2d<f32>;
@group(0) @binding(2) var linear_filter: sampler;

struct Quad {
    @builtin(position) pos: vec4f,
    @location(0) local: vec2f,
    @location(1) @interpolate(flat) area: vec4f,
    // Les identifiants de style et d'effet doivent rester exacts sous perspective.
    @location(2) @interpolate(flat) ink: vec4f,
    @location(3) @interpolate(flat) style: vec4f,
    // La perspective ne doit pas interpoler le type de fond ni les rayons de la bande.
    @location(4) @interpolate(flat) filter_params: vec4f,
    @location(5) @interpolate(flat) extent: vec2f,
    @location(6) reveal: vec4f,
    @location(7) @interpolate(flat) effect: vec4f,
    @location(8) axis: f32,
    @location(9) @interpolate(flat) effect2: vec4f,
    @location(10) @interpolate(flat) effect3: vec4f,
    @location(11) @interpolate(flat) effect4: vec4f,
    @location(12) @interpolate(flat) effect5: vec4f,
    @location(13) @interpolate(flat) effect6: vec4f,
}

/// Le repère du projet reste inchangé pour toutes les tailles de panneau et de sortie.
@vertex fn vertex(@builtin(vertex_index) n: u32,
    @location(0) box_rect: vec4f, @location(1) area: vec4f, @location(2) tr: vec4f,
    @location(3) ink: vec4f, @location(4) style: vec4f, @location(5) effect: vec4f,
    @location(6) motion: vec4f, @location(7) frame: vec4f, @location(8) animation: vec4f,
    @location(9) effect2: vec4f, @location(10) effect3: vec4f, @location(11) effect4: vec4f,
    @location(12) effect5: vec4f, @location(13) effect6: vec4f, @location(14) plane: vec4f) -> Quad {
    let uv = vec2f(f32(n & 1u),f32(n >> 1u));
    let local = uv * box_rect.zw + (2.0 * uv - 1.0) * (3.0 * style.y + 1.0 + select(0.0,style.w,style.x==2.0 || style.x==4.0));
    let point=box_rect.xy+local;
    let at = tr.xy + mat2x2f(tr.z,tr.w,-tr.w+motion.x,tr.z+motion.y) * point;
    // La division homogène conserve la perspective des masques et du contour.
    let w = 1.0 + dot(point - plane.xy, plane.zw);
    let pixel = view.rect.xy * w + view.rect.zw * at / view.size.xy;
    var o: Quad;
    o.pos = vec4f(pixel / view.size.zw * vec2f(2.0,-2.0) + vec2f(-1.0,1.0)*w,0.0,w);
    o.local = local;
    o.area = area;
    // Les aplats n'ont pas de masque. Leurs coordonnées libres portent le filtre du calque.
    let factors = select(effect.xy, area.xy, style.x == 0.0);
    let rgb = clamp((ink.rgb*factors.x-0.5)*factors.y+0.5,vec3f(0.0),vec3f(1.0));
    o.ink = vec4f(rgb,ink.a);
    o.style = style;
    o.filter_params = effect;
    o.extent = box_rect.zw;
    o.reveal=vec4f((point-frame.xy)*frame.zw,motion.zw);
    o.effect=animation;
    o.axis=point.x;
    o.effect2=effect2;
    o.effect3=effect3;
    o.effect4=effect4;
    o.effect5=effect5;
    o.effect6=effect6;
    return o;
}

/// Les deux pixels de garde du masque isolent les mots voisins dans l'atlas.
fn mask_at(p: vec2f, area: vec4f) -> vec2f {
    // La colonne du madd ne se répète qu’à l’horizontale, même sous une caméra 3D.
    if area.z == 1.0 && (p.y < 0.0 || p.y >= area.w) { return vec2f(0.0); }
    let t = clamp(p,vec2f(0.5),area.zw-0.5);
    return textureSampleLevel(masks, linear_filter, (area.xy+t)/vec2f(textureDimensions(masks)),0.0).rg;
}

/// Évalue le contour d'une boîte CSS arrondie, y compris les bordures interrompues.
fn box_alpha(q: Quad, aa: f32) -> f32 {
    let half_size = q.extent * 0.5;
    if q.filter_params.w == 1.0 {
        let p = q.local-half_size;
        let rx = min(half_size.x,select(q.filter_params.y,q.filter_params.z,p.x>=0.0));
        let x = abs(p.x)-half_size.x;
        var edge = max(x,abs(p.y)-half_size.y);
        if rx > 0.0 && x > -rx {
            let at = vec2f((x+rx)/rx,p.y/half_size.y);
            edge = (length(at)-1.0)*min(rx,half_size.y);
        }
        return 1.0-smoothstep(-aa,aa,edge);
    }
    let radius = min(q.style.z,min(half_size.x,half_size.y));
    let rel = abs(q.local-half_size) - half_size + radius;
    let d = length(max(rel,vec2f(0.0))) + min(max(rel.x,rel.y),0.0) - radius;
    let w = q.style.w;
    let softness = max(aa,q.style.y*1.6);
    let a = 1.0-smoothstep(-softness,softness,d);
    // Une ombre externe laisse l'intérieur du contour d'origine transparent.
    if q.filter_params.w == 2.0 {
        let inside = abs(q.local + q.filter_params.yz - half_size) - half_size + radius;
        let edge = length(max(inside,vec2f(0.0))) + min(max(inside.x,inside.y),0.0) - radius;
        return a * smoothstep(-aa,aa,edge);
    }
    if w <= 0.0 {return a;}
    let kind = q.filter_params.x;
    let b = a*smoothstep(-w-aa,-w+aa,d);
    let pos = select(q.local.y,q.local.x,rel.y>rel.x);
    if kind==1.0 && fract(pos/(6.0*w))>0.5 {return 0.0;}
    if kind==2.0 && length(vec2f((fract(pos/(2.0*w))-0.5)*2.0*w,d+0.5*w))>w*0.5 {return 0.0;}
    if kind==3.0 && -d>w/3.0 && -d<2.0*w/3.0 {return 0.0;}
    return b;
}

/// Reveals are evaluated before sampling the glyph atlas, in the untransformed frame.
fn reveal(q: Quad) -> f32 {
    let code = i32(abs(q.reveal.z));
    let p = q.reveal.w;
    if code == 0 || p >= 1.0 {return 1.0;}
    if p <= 0.0 {return 0.0;}
    let x = select(q.reveal.x,1.0-q.reveal.x,q.reveal.z<0.0);
    let y = q.reveal.y;
    var at = x;
    switch code {
        case 16: {at=1.0-x;}
        case 18: {at=abs(2.0*x-1.0);}
        case 19: {at=abs(2.0*y-1.0);}
        case 20: {at=length(vec2f(x,y)-0.5)*1.414214;}
        case 21: {at=0.8*x+0.2*y;}
        case 22: {at=fract(x*16.0);}
        case 23: {
            let d=abs(fract(vec2f(x*10.0,y*3.0))-0.5);
            at=d.x+d.y;
        }
        default: {}
    }
    return 1.0-smoothstep(p-0.002,p+0.002,at);
}

/// Normalized clockwise distance starting at the top left, shared by every border effect.
fn perimeter(p: vec2f, size: vec2f) -> f32 {
    let edge=min(p,size-p);
    let horizontal=select(p.x,2.0*size.x+size.y-p.x,p.y>size.y*0.5);
    let vertical=select(size.x+p.y,2.0*(size.x+size.y)-p.y,p.x<size.x*0.5);
    return select(vertical,horizontal,edge.y<edge.x)/(2.0*(size.x+size.y));
}

/// Apply successive masks and highlights to the previous unpremultiplied color.
fn effect_ink(q: Quad, effect: vec4f, previous: vec4f) -> vec4f {
    let kind=i32(round(effect.x));
    let t=effect.y;
    let k=effect.z;
    let axis=0.5+q.axis*effect.w;
    var uv=q.local/q.extent;
    if effect.w<0.0 {uv.x=1.0-uv.x;}
    var ink=previous;
    if kind>=60 && kind<68 {
        let p=perimeter(q.local,q.extent);
        switch kind {
            case 60: {if p>t {discard;}}
            case 61: {if fract(2.0*p)>t {discard;}}
            case 62,67: {
                let at=abs(fract(select(p,p*2.0,kind==67)-t+0.5)-0.5);
                let bright=1.0-smoothstep(0.0,select(0.04,0.015,kind==67),at);
                ink=vec4f(mix(ink.rgb,vec3f(1.0),bright),ink.a*(0.3+0.7*bright));
            }
            case 63: {if fract(p*round((q.extent.x+q.extent.y)/14.0)-4.0*t)>0.58 {discard;}}
            case 66: {
                let corner=min(q.local,q.extent-q.local);
                if any(corner>q.extent*0.5*t) {discard;}
            }
            default: {}
        }
    }
    switch kind {
        case 30: {if 1.0-uv.x>t {discard;}}
        case 31,52: {if uv.x>t {discard;}}
        case 32,50: {if abs(2.0*uv.x-1.0)>t {discard;}}
        case 33: {if 1.0-abs(2.0*uv.x-1.0)>t {discard;}}
        case 35: {if abs(uv.x-(1.4*t-0.2))>0.18 {discard;}}
        case 51: {if 1.0-uv.y>t {discard;}}
        case 54: {
            let wave=0.5+0.5*cos(6.283185*(uv.x+uv.y*0.25-t));
            ink=vec4f(mix(ink.rgb,vec3f(0.2,0.7,0.9),0.55*k*wave),ink.a);
        }
        case 55, 72, 94, 96, 103: {
            let x=select(uv.x,axis,kind!=55);
            let band=1.0-smoothstep(0.0,0.23,abs(x-(t*1.5-0.25)));
            var hi=vec3f(1.0);
            if kind==72 || kind==103 {hi=vec3f(1.0,0.8,0.37);}
            if kind==94 {hi=vec3f(1.0,0.38,0.93);}
            if kind==96 {hi=vec3f(0.4,0.95,1.0);}
            ink=vec4f(mix(ink.rgb,hi,clamp(k*band,0.0,1.0)),ink.a);
        }
        case 70: {if axis>t {discard;}}
        default: {}
    }
    return ink;
}

/// Distances locales des voiles, cadres et ornements, avant projection de la caméra.
fn ornament(q:Quad,aa:f32)->vec4f {
    let code=i32(round(-q.effect.x));
    let t=q.effect.y;
    let weight=q.effect.z;
    let reach=q.effect.w;
    let alt=q.effect2.rgb;
    let em=q.effect4.z;
    let half=q.extent*0.5;
    let xy=(q.local-half)*vec2f(q.effect4.x,1.);
    let uv=xy/half;
    let p=abs(xy);
    let rel=half-p;
    let a=max(aa,0.001);
    let e=smoothstep(0.,0.38,t);
    var rgb=q.ink.rgb;
    var sd=max(-rel.x,-rel.y);
    var fade=1.;
    let r=min(q.style.z,min(half.x,half.y));
    let corner=r-rel;
    let box=length(max(corner,vec2f(0.)))+min(max(corner.x,corner.y),0.)-r;
    switch code {
        case 508:{
            let end=(q.extent.x+2.*reach);
            let edge=q.local.y/q.extent.y*2.-1.;
            let dist=xy.x+half.x+reach*(1.+edge);
            sd=max(box,dist-end*e);
            rgb=mix(alt,rgb,smoothstep(dist-2.*a,dist+2.*a,end*smoothstep(0.09,0.48,t)));
        }
        case 509:{
            let f=abs(uv.x)+0.28*abs(uv.y);
            let ripples=sin(uv.x*17.+uv.y*3.+t*7.)*reach;
            sd=max(box,(f-1.6*smoothstep(0.,.59,t))*half.x+ripples);
            rgb=mix(rgb,alt,.32+.24*cos(7.*f+t*6.));
        }
        case 510:{
            let edge=half.y*(1.-e)*2.-half.y+reach*pow(abs(uv.x),.65)+pow(abs(uv.x),6.)*half.y*.55;
            sd=max(max(edge-xy.y,-rel.x),-rel.y);
            rgb=mix(rgb,alt,1.-smoothstep(weight-a,weight+a,min(xy.y-edge,rel.x)));
        }
        case 511:{
            sd=max(box,p.x-half.x*e);
            let light=abs(xy.x+.34*xy.y-(half.x+reach+.34*half.y)*(2.*smoothstep(.2,.94,t)-1.));
            rgb=mix(rgb,alt,max(.42*(1.-smoothstep(0.,max(.01,reach),light)),.64*(1.-smoothstep(weight-a,weight+a,-sd))));
        }
        case 512:{
            let f=reach*(1.+.8*(1.-e));
            let other=r-rel;
            let central=length(max(other+f,vec2f(0.)))+min(max(other.x,other.y)+f,0.)-r;
            let top=xy.y-xy.x*half.y/half.x;
            rgb=mix(select(alt,q.effect3.rgb,top>0.),rgb,1.-smoothstep(-a,a,central));
            sd=max(box,max(p.x-half.x*e,abs(top)-half.y*1.86));
            fade=e;
        }
        case 513:{
            let horizontal=1.-smoothstep(.33,1.,abs(uv.x)/max(.001,e));
            fade=horizontal*(1.-smoothstep(.52,1.,abs(uv.y)));
            let band=abs(uv.y-.64)*half.y;
            rgb=mix(rgb,alt,.87*(1.-smoothstep(0.,max(weight,.01),band)));
        }
        case 608:{
            let cornerMark=abs(abs(rel.x-reach)+abs(rel.y-reach)-reach*.68);
            let hair=min(max(rel.x,half.y*(1.-e)-p.y),max(rel.y,half.x*(1.-e)-p.x));
            sd=min(cornerMark-weight*.5,hair-weight);
            rgb=select(rgb,alt,cornerMark<weight);
            fade=e;
        }
        case 609:{
            let distance=abs(perimeter(q.local,q.extent)-t);
            let glow=1.-smoothstep(0.,max(reach,.01),min(distance,1.-distance)*2.*(q.extent.x+q.extent.y));
            sd=abs(box+weight*.65)-weight*(.4+.22*glow);
            rgb=mix(rgb,alt,glow);
            fade=.35+.65*glow;
        }
        case 610:{
            let stone=p.x+abs(rel.y-reach)-reach;
            let strip=max(min(abs(rel.y-reach*.45),abs(rel.y-1.55*reach))-weight*.5,max(1.7*reach-p.x,p.x-half.x*e));
            sd=min(stone,strip);
            rgb=select(rgb,alt,stone<=0.);
        }
        case 611:{
            let arc=abs(rel.x-reach*(.52+uv.y*uv.y))-weight*.5;
            let jewel=length(vec2f(rel.x-weight,p.y))-weight;
            sd=min(arc,jewel);
            sd=max(sd,p.y-e*half.y);
            rgb=select(rgb,alt,jewel<=0.);
        }
        case 612:{
            let spacing=half.x/max(1.,q.effect4.y);
            let i=round(xy.x/spacing);
            let large=i%3.==0.;
            let size=weight*select(.7,1.35,large);
            sd=abs(xy.x-spacing*i)+abs(rel.y-1.4*weight)-size*smoothstep(0.,.34,t-abs(i)*.56/q.effect4.y);
            rgb=select(rgb,alt,large);
        }
        case 613:{
            let gap=reach*(1.+3.*(1.-e));
            sd=min(abs(box+weight*.5),abs(box+weight*.5+gap))-weight*.5;
            rgb=select(rgb,alt,-box>weight+gap*.5);
            fade=e;
        }
        default:{}
    }
    let opacity=q.ink.a*fade*(1.-smoothstep(-a,a,sd));
    return vec4f(rgb*opacity,opacity);
}

/// Mélange prémultiplié des masques et des aplats dans la même passe que la vidéo.
@fragment fn fragment(q: Quad) -> @location(0) vec4f {
    let step = max(length(dpdx(q.local)),length(dpdy(q.local)));
    let lo = max(view.rect.xy,view.clip.xy);
    let hi = min(view.rect.xy+view.rect.zw,view.clip.zw);
    if any(q.pos.xy<lo)||any(q.pos.xy>=hi){discard;}
    var visible=reveal(q);
    // Balayage dans le repère du glyphe, avant la projection en perspective.
    if i32(round(q.effect6.x)) == 130 {
        let feather = max(q.effect6.w * 0.075, step + 1.6 * q.style.y);
        let edge = q.effect6.z + mix(q.effect6.w + feather, -feather, q.effect6.y);
        visible *= smoothstep(edge - feather, edge + feather, q.axis);
    }
    if visible<=0.0 || q.ink.a<=0.0 {discard;}
    if q.style.x == -1.0 {
        if any(q.local < vec2f(0.0)) || any(q.local >= q.extent) {discard;}
        let pixel = q.area.xy + clamp(q.local/q.extent*q.area.zw,vec2f(0.5),q.area.zw-0.5);
        let tex = textureSampleLevel(masks,linear_filter,pixel/vec2f(textureDimensions(masks)),0.0);
        let opacity = tex.a*q.ink.a*visible;
        // Les pixels du SVG issus de tiny-skia ont déjà un alpha prémultiplié.
        return vec4f(tex.rgb*select(opacity,q.ink.a*visible,q.style.z == 1.0),opacity);
    }
    if q.style.x == -2.0 {
        let p = abs(q.local-q.extent*0.5)-q.area.xy+q.area.z;
        let d = length(max(p,vec2f(0.0)))+min(max(p.x,p.y),0.0)-q.area.z;
        let soft = max(0.5*step,1.6*q.area.w);
        let opacity = smoothstep(-soft,soft,d)*q.ink.a;
        return vec4f(q.ink.rgb*opacity,opacity);
    }
    if q.style.x==0. && q.effect.x<0. {return ornament(q,step*.5)*visible;}
    var ink=q.ink;
    if q.effect.x>0.0 {
        let effects=array(q.effect,q.effect2,q.effect3,q.effect4,q.effect5,q.effect6);
        for (var i=0u; i<6u; i++) {
            if effects[i].x==0.0 {break;}
            ink=effect_ink(q,effects[i],ink);
        }
    }
    // Reflet du texte dans le repère du groupe, indépendant du masque du glyphe.
    if q.style.x == 1.0 && q.filter_params.w > 0.0 {
        let distance = abs(q.local.x-q.filter_params.z)/q.filter_params.w;
        let band = 1.0-smoothstep(0.0,0.23,distance);
        ink=vec4f(mix(ink.rgb,vec3f(0.4,0.95,1.0),clamp(q.style.w*band,0.0,1.0)),ink.a);
    }
    var a = 0.0;
    if q.style.x == 0.0 {
        a = box_alpha(q,0.5*step);
    }else{
        var m = vec2f(0.0);
        let detail=i32(round(-q.effect.x));
        if detail==708 || detail==1116 {
            let at=select(q.local.x,q.extent.x-q.local.x,q.effect.z<0.)/q.extent.x;
            let feather=select(.025,q.effect2.x*q.effect2.y/q.extent.x,detail==1116);
            ink=vec4f(ink.rgb,ink.a*(1.-smoothstep(q.effect.y-max(.001,feather),q.effect.y+max(.001,feather),at)));
        }
        if detail==712 && fract((q.local.x+q.local.y)/q.effect.z)>.4+.6*q.effect.y {discard;}
        if detail==811 {
            let y=1.-q.local.y/q.extent.y;
            if fract(y*q.effect.w)>.78 {discard;}
            let dx=sin(q.effect.y*6.28318+floor(y*q.effect.w)*1.7)*q.effect.z;
            m=mask_at(vec2f(q.local.x+dx,y*q.extent.y/.38)*q.style.z,q.area);
        }else if q.style.y>2.0 {
            // Le motif tournant supprime les répliques de contours des grands halos.
            var phase = fract(dot(floor(q.local), vec2f(0.75487766,0.56984029)))*6.2831853;
            // Décorrèle les trois halos pour éviter les motifs dans la diffusion intense.
            if q.style.x==3.0 {
                let seed = dot(floor(q.local),vec2f(12.9898,78.233));
                phase = fract(sin(seed)*4375.8545 + q.style.y*0.017)*6.2831853;
            }
            var direction = vec2f(cos(phase),sin(phase));
            for(var i=0;i<64;i++){
                let distance = sqrt(-2.0*log(1.0-(f32(i)+0.5)/64.0))*q.style.y;
                m += mask_at((q.local+direction*distance)*q.style.z,q.area)/64.0;
                direction = mat2x2f(-0.737369,0.675490,-0.675490,-0.737369)*direction;
            }
        }else if q.style.y>0.0 {
            let weights=array<f32,5>(0.05449,0.24420,0.40262,0.24420,0.05449);
            for(var y=0;y<5;y++){
                for(var x=0;x<5;x++){
                    let delta = mat2x2f(0.8,0.6,-0.6,0.8)*vec2f(f32(x-2),f32(y-2))*q.style.y;
                    m+=weights[x]*weights[y]*mask_at((q.local+delta)*q.style.z,q.area);
                }
            }
        }else if step*q.style.z>1.55 {
            // Le pas du filtre se mesure en texels du masque, pas en unités du projet.
            let d=vec2f(0.25*step);
            let e=vec2f(d.x,-d.y);
            m=0.25*(mask_at((q.local+d)*q.style.z,q.area)+mask_at((q.local-d)*q.style.z,q.area)+mask_at((q.local+e)*q.style.z,q.area)+mask_at((q.local-e)*q.style.z,q.area));
        }else{m=mask_at((q.local)*q.style.z,q.area);}
        a = select(m.r,m.g,q.style.x==2.0);
        // Renforce la diffusion du néon sans modifier les autres flous.
        if q.style.x==3.0 { a = min(1.0, a*q.style.w); }
        // Dilatation du contour animé ou du tube néon.
        if (q.style.x==2.0 || q.style.x==4.0) && q.style.w>0.0 {
            for(var i=0;i<12;i++){
                let angle=f32(i)*0.523599;
                let delta=vec2f(cos(angle),sin(angle))*q.style.w;
                let sample=mask_at((q.local+delta)*q.style.z,q.area);
                a=max(a,select(max(sample.r,sample.g),sample.r,q.style.x==4.));
            }
        }
        // La colonne de liaison se répète uniquement entre ses deux extrémités, halo compris.
        if q.area.z == 1.0 {
            let softness = max(step * .5, q.style.y * 1.6);
            a *= smoothstep(-softness, softness, min(q.local.x, q.extent.x-q.local.x));
        }
        // Compensation de contraste des bords anticrénelés sur le texte net.
        if q.style.y == 0.0 { a = pow(a,0.61); }
    }
    let opacity=a*ink.a*visible;
    return vec4f(ink.rgb*opacity,opacity);
}

