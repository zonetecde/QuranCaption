struct Scene {
    rect: vec4f,
    clip: vec4f,
    output: vec4f,
    overlay: array<vec4f,5>,
    blur_taps: array<vec4f,25>,
}
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var back: texture_2d<f32>;
@group(0) @binding(2) var linear_filter: sampler;

/// Triangle plein écran, sans attributs de sommet.
@vertex fn vs(@builtin(vertex_index) n: u32) -> @builtin(position) vec4f {
    return vec4f(f32(n & 1u) * 4.0 - 1.0, f32(n & 2u) * 2.0 - 1.0, 0.0, 1.0);
}

/// Vérifie les limites d'une couche avant composition.
fn inside(uv: vec2f) -> bool {
    return all(uv >= vec2f(0.0)) && all(uv < vec2f(1.0));
}

/// Interpole entre les cinq arrêts du dégradé CSS, y compris les transitions franches.
fn ramp(pos: f32, start: f32, end: f32) -> f32 {
    if end <= start { return step(end, pos); }
    let t = clamp((pos - start) / (end - start), 0.0, 1.0) * 4.0;
    let j = min(u32(t), 3u);
    let points = scene.overlay[4];
    let previous = vec4f(0.0, points.xyz);
    return mix(previous[j], points[j], t - f32(j));
}

/// Renvoie l'opacité du masque dans le repère du projet.
fn fade_mask(uv: vec2f) -> f32 {
    let mode = u32(scene.overlay[1].x);
    if mode == 0u { return 1.0; }
    let named = scene.overlay[1].z;
    let other = scene.overlay[1].w;
    let end = scene.overlay[2].x;
    let width = end * scene.overlay[2].y;
    let start = end - width;
    let shape = scene.overlay[3];
    switch mode {
        case 1u: { return mix(other, named, ramp(uv.y, start, end)); }
        case 2u: { return mix(other, named, ramp(1.0 - uv.y, start, end)); }
        case 4u: { return mix(named, other, ramp(uv.x, start, end)); }
        case 5u: { return mix(named, other, ramp(1.0 - uv.x, start, end)); }
        case 3u, 6u, 7u: {
            let axis = 2.0 * select(uv.y, uv.x, mode == 6u);
            // Les deux moitiés d'une courbe non symétrique parcourent les arrêts dans le même sens.
            var t = ramp(axis, start, end);
            if axis >= 1.0 { t = 1.0 - ramp(axis, 2.0 - end, 2.0 - start); }
            return select(mix(named, other, t), mix(other, named, t), mode == 3u);
        }
        case 8u: {
            let d = length(2.0 * min(uv, 1.0 - uv) / shape.zw);
            return mix(named, other, ramp(d, start, end));
        }
        case 9u: {
            var a = vec4f(ramp(uv.x, start, end), ramp(uv.y, start, end),
                ramp(1.0 - uv.x, start, end), ramp(1.0 - uv.y, start, end));
            // Le masque inversé utilise intersect, les autres faces sont réunies avec source-over.
            if scene.overlay[2].z > 0.5 {
                a = mix(vec4f(named), vec4f(1.0), a);
                return a.x * a.y * a.z * a.w;
            }
            return 1.0 - (1.0 - other) * a.x * a.y * a.z * a.w;
        }
        case 10u: {
            let d = length(2.0 * (uv - shape.xy) / shape.zw);
            return mix(other, named, ramp(d, 1.0 - width, 1.0));
        }
        default: {
            let corner = vec2f(select(0.0, 1.0, mode == 12u || mode == 14u),
                select(0.0, 1.0, mode >= 13u));
            return mix(named, other, ramp(length((uv - corner) / shape.zw), start, end));
        }
    }
}

/// Applique la couleur avant le filtre de flou, comme les deux éléments de VideoOverlay.
fn tinted(uv: vec2f) -> vec3f {
    let tint = scene.overlay[0];
    let base = textureSampleLevel(back, linear_filter, uv, 0.0).rgb;
    if tint.a == 0.0 { return base; }
    return mix(base, tint.rgb, tint.a * fade_mask(uv));
}

/// Échantillonne le fond en pixels du projet. Sans flou, chaque source est lue une seule fois.
fn compose(pixel: vec2f) -> vec3f {
    if any(pixel < scene.clip.xy) || any(pixel >= scene.clip.zw) { return vec3f(0.07,0.09,0.12); }
    let uv = (pixel - scene.rect.xy) / scene.rect.zw;
    if !inside(uv) { return vec3f(0.07,0.09,0.12); }
    let blur = scene.overlay[1].y;
    if blur <= 0.0 { return tinted(uv); }
    let ratio = scene.rect.z / scene.rect.w;
    let logical = min(vec2f(1920.0, 1080.0), vec2f(1080.0 * ratio, 1920.0 / ratio));
    let weights = array<f32, 5>(0.05449, 0.24420, 0.40262, 0.24420, 0.05449);
    var rgb = vec3f(0.0);
    for (var y = 0; y < 5; y++) {
        for (var x = 0; x < 5; x++) {
            let step_px = mat2x2f(0.8, 0.6, -0.6, 0.8) * vec2f(f32(x - 2), f32(y - 2));
            let pos = clamp(uv + step_px * blur / logical, vec2f(0.0), vec2f(0.999999));
            rgb += weights[x] * weights[y] * tinted(pos);
        }
    }
    return rgb;
}

/// Compense la conversion matérielle si la cible impose le format sRGB.
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    if scene.output.z>0.5 {return vec4f(0.0);}
    var c = compose(pos.xy)*scene.output.x;
    if scene.output.y > 0.5 {
        c = select(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), c > vec3f(0.04045));
    }
    return vec4f(c, 1.0);
}

/// Filtre les 25 positions précalculées d'un fond seul, à l'échelle du projet.
@fragment fn blur_single(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = (pos.xy - scene.rect.xy) / scene.rect.zw;
    let mask = scene.overlay[1];
    let end = scene.overlay[2].x;
    let start = end - end * scene.overlay[2].y;
    let tint = scene.overlay[0];
    var rgb = vec3f(0.0);
    for (var i = 0u; i < 25u; i++) {
        let tap = scene.blur_taps[i];
        let at = clamp(uv + tap.xy, vec2f(0.0), vec2f(0.999999));
        let texel = textureSampleLevel(back, linear_filter, at, 0.0);
        let opacity = mix(mask.w, mask.z, ramp(at.y, start, end));
        rgb += tap.z * mix(texel.rgb, tint.rgb, tint.a * opacity);
    }
    return vec4f(rgb * scene.output.x, 1.0);
}
