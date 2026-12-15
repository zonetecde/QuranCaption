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
    @location(1) area: vec4f,
    @location(2) ink: vec4f,
    @location(3) style: vec4f,
    @location(4) filter_params: vec4f,
    @location(5) extent: vec2f,
}

/// Le repère du projet reste inchangé pour toutes les tailles de panneau et de sortie.
@vertex fn vertex(@builtin(vertex_index) n: u32,
    @location(0) box_rect: vec4f, @location(1) area: vec4f, @location(2) tr: vec4f,
    @location(3) ink: vec4f, @location(4) style: vec4f, @location(5) effect: vec4f) -> Quad {
    let uv = vec2f(f32(n & 1u),f32(n >> 1u));
    let local = uv * box_rect.zw + (2.0 * uv - 1.0) * (3.0 * style.y + 1.0);
    let at = tr.xy + mat2x2f(tr.z,tr.w,-tr.w,tr.z) * (box_rect.xy + local);
    let pixel = view.rect.xy + view.rect.zw * at / view.size.xy;
    var o: Quad;
    o.pos = vec4f(pixel / view.size.zw * vec2f(2.0,-2.0) + vec2f(-1.0,1.0),0.0,1.0);
    o.local = local;
    o.area = area;
    // Les aplats n'ont pas de masque. Leurs coordonnées libres portent le filtre du calque.
    let factors = select(effect.xy, area.xy, style.x == 0.0);
    let rgb = clamp((ink.rgb*factors.x-0.5)*factors.y+0.5,vec3f(0.0),vec3f(1.0));
    o.ink = vec4f(rgb,ink.a);
    o.style = style;
    o.filter_params = effect;
    o.extent = box_rect.zw;
    return o;
}

/// Les deux pixels de garde du masque isolent les mots voisins dans l'atlas.
fn mask_at(p: vec2f, area: vec4f) -> vec2f {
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

/// Mélange prémultiplié des masques et des aplats dans la même passe que la vidéo.
@fragment fn fragment(q: Quad) -> @location(0) vec4f {
    let step = max(length(dpdx(q.local)),length(dpdy(q.local)));
    let lo = max(view.rect.xy,view.clip.xy);
    let hi = min(view.rect.xy+view.rect.zw,view.clip.zw);
    if any(q.pos.xy<lo)||any(q.pos.xy>=hi){discard;}
    if q.style.x == -1.0 {
        if any(q.local < vec2f(0.0)) || any(q.local >= q.extent) {discard;}
        let pixel = q.area.xy + clamp(q.local/q.extent*q.area.zw,vec2f(0.5),q.area.zw-0.5);
        let tex = textureSampleLevel(masks,linear_filter,pixel/vec2f(textureDimensions(masks)),0.0);
        let opacity = tex.a*q.ink.a;
        // Les pixels du SVG issus de tiny-skia ont déjà un alpha prémultiplié.
        return vec4f(tex.rgb*select(opacity,q.ink.a,q.style.z == 1.0),opacity);
    }
    if q.style.x == -2.0 {
        let p = abs(q.local-q.extent*0.5)-q.area.xy+q.area.z;
        let d = length(max(p,vec2f(0.0)))+min(max(p.x,p.y),0.0)-q.area.z;
        let soft = max(0.5*step,1.6*q.area.w);
        let opacity = smoothstep(-soft,soft,d)*q.ink.a;
        return vec4f(q.ink.rgb*opacity,opacity);
    }
    var a = 0.0;
    if q.style.x == 0.0 {
        a = box_alpha(q,0.5*step);
    }else{
        var m = vec2f(0.0);
        if q.style.y>2.0 {
            // Le motif tournant supprime les répliques de contours des grands halos.
            let phase = fract(dot(floor(q.local), vec2f(0.75487766,0.56984029)))*6.2831853;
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
        }else if step>1.55 {
            let d=vec2f(0.25*step);
            let e=vec2f(d.x,-d.y);
            m=0.25*(mask_at((q.local+d)*q.style.z,q.area)+mask_at((q.local-d)*q.style.z,q.area)+mask_at((q.local+e)*q.style.z,q.area)+mask_at((q.local-e)*q.style.z,q.area));
        }else{m=mask_at((q.local)*q.style.z,q.area);}
        a = select(m.r,m.g,q.style.x==2.0);
        // Compensation de contraste des bords anticrénelés sur le texte net.
        if q.style.y == 0.0 { a = pow(a,0.61); }
    }
    let opacity=a*q.ink.a;
    return vec4f(q.ink.rgb*opacity,opacity);
}

