struct Clip {
    key: vec4f,
    mix: vec4f,
    place: vec4f,
    source: vec4f,
    scale: vec4f,
    crop: vec4f,
    tone: vec4f,
    color: vec4f,
}
struct VideoTrack {
    frame: vec4f,
    transition: vec4f,
    color: vec4f,
    main: Clip,
    incoming: Clip,
    bounds: vec4f,
    viewport: vec4f,
}
@group(0) @binding(0) var<uniform> track: VideoTrack;
@group(0) @binding(1) var current_picture: texture_2d<f32>;
@group(0) @binding(2) var incoming_picture: texture_2d<f32>;
@group(0) @binding(3) var linear_filter: sampler;

struct Vertex {
    @builtin(position) position: vec4f,
    @location(0) uv: vec2f,
}

/// Le triangle couvre la texture intermédiaire, avec un UV dans le repère du projet.
@vertex fn vs(@builtin(vertex_index) n: u32) -> Vertex {
    let xy = vec2f(f32(n & 1u) * 2.0, f32(n & 2u));
    return Vertex(vec4f(xy * 2.0 - 1.0, 0.0, 1.0), vec2f(xy.x, 1.0 - xy.y));
}

/// Inverse rotation et zoom autour du point d'ancrage dans le repère physique du plan.
fn media_uv(uv: vec2f, clip: Clip) -> vec2f {
    let frame = track.frame.xy;
    let ratio = (frame.x / frame.y) / clip.source.x;
    let factors = vec2f(ratio, 1.0 / ratio);
    let extent = select(max(factors, vec2f(1.0)), min(factors, vec2f(1.0)), clip.source.y > 0.5);
    let size = frame / extent;
    let anchor = clip.place.zw;
    let offset = (uv - 0.5 - clip.place.xy) * frame - (anchor - 0.5) * size;
    let inverse = mat2x2f(clip.source.z, -clip.source.w, clip.source.w, clip.source.z);
    return anchor + (inverse * offset) / (size * clip.scale.xy);
}

/// Retourne le clip en alpha prémultiplié avec sa propre transparence et couleur de découpe.
fn keyed_sample(image: texture_2d<f32>, pos: vec2f, clip: Clip) -> vec4f {
    let rgba = textureSampleLevel(image, linear_filter, pos, 0.0);
    var rgb = rgba.rgb;
    var alpha = rgba.a * clamp(clip.mix.z, 0.0, 1.0);
    if clip.mix.w > 0.5 {
        let d = distance(rgb, clip.key.rgb);
        alpha *= smoothstep(clip.key.w, clip.key.w + max(0.001, clip.mix.x), d);
        rgb.g = mix(rgb.g, min(rgb.g, max(rgb.r, rgb.b)), clip.mix.y);
    }
    return vec4f(rgb * alpha, alpha);
}

/// Corrige la couleur après la découpe chromatique, sans modifier la couverture.
fn grade(rgba: vec4f, clip: Clip) -> vec4f {
    let c = clip.color;
    let t = clip.tone;
    if rgba.a <= 0.0 || (all(t == vec4f(0.0)) && all(c == vec4f(0.0))) { return rgba; }
    let luma = vec3f(0.2126, 0.7152, 0.0722);
    var rgb = rgba.rgb / rgba.a * exp2(t.x);
    rgb *= vec3f(1.0) + vec3f(c.y + c.z * 0.5, -c.z, -c.y + c.z * 0.5) * 0.35;
    let y = clamp(dot(rgb, luma), 0.0, 1.0);
    rgb += vec3f((t.z * (1.0 - y) + t.w * y) * y * (1.0 - y) * 2.0);
    rgb = (rgb - 0.5) * (1.0 + t.y) + 0.5;
    let gray = vec3f(dot(rgb, luma));
    var chroma = rgb - gray;
    if c.w != 0.0 {
        let axis = vec3f(0.57735027);
        chroma = chroma * cos(c.w) + cross(axis, chroma) * sin(c.w)
            + axis * dot(axis, chroma) * (1.0 - cos(c.w));
        chroma -= vec3f(dot(chroma, luma));
    }
    rgb = gray + chroma * (1.0 + c.x);
    return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)) * rgba.a, rgba.a);
}

/// Échantillonne une spirale dans le cadre recadré, avant de mélanger les pistes.
fn sample_clip(image: texture_2d<f32>, uv: vec2f, clip: Clip) -> vec4f {
    let pos = media_uv(uv, clip);
    if any(pos < clip.crop.xy) || any(pos >= clip.crop.zw) { return vec4f(0.0); }
    if clip.scale.z <= 0.0 { return grade(keyed_sample(image, pos, clip), clip); }
    let radius = clip.scale.z / track.viewport.zw;
    let dx = media_uv(uv + vec2f(radius.x, 0.0), clip) - pos;
    let dy = media_uv(uv + vec2f(0.0, radius.y), clip) - pos;
    let inset = min(0.5 / vec2f(textureDimensions(image)), (clip.crop.zw - clip.crop.xy) * 0.5);
    var sum = vec4f(0.0);
    var direction = vec2f(1.0, 0.0);
    for (var i = 0; i < 32; i++) {
        let f = (f32(i) + 0.5) / 32.0;
        let offset = (dx * direction.x + dy * direction.y) * (2.4 * sqrt(f));
        let p = clamp(pos + offset, clip.crop.xy + inset, clip.crop.zw - inset);
        sum += keyed_sample(image, p, clip) * (1.0 - f);
        direction = mat2x2f(-0.737369, 0.675490, -0.675490, -0.737369) * direction;
    }
    return grade(sum / 16.0, clip);
}

/// Samples the existing project-space clip without revealing content beyond its frame.
fn sample_in_frame(image: texture_2d<f32>, uv: vec2f, clip: Clip) -> vec4f {
    if any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0)) { return vec4f(0.0); }
    return sample_clip(image, uv, clip);
}

/// Blurs in project space so differently sized sources have the same apparent blur.
fn blurred_clip(image: texture_2d<f32>, uv: vec2f, clip: Clip, radius: vec2f) -> vec4f {
    // Combine les rayons pour éviter deux boucles de flou imbriquées pendant le fondu.
    if clip.scale.z > 0.0 {
        var merged = clip;
        merged.scale.z = length(vec2f(clip.scale.z, radius.x * track.viewport.z * 0.707107));
        return sample_clip(image, uv, merged);
    }
    var rgba = vec4f(0.0);
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let weight = f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
            let pos = clamp(uv + vec2f(f32(x), f32(y)) * radius, vec2f(0.0), vec2f(1.0) - 0.00001);
            rgba += sample_clip(image, pos, clip) * weight;
        }
    }
    return rgba;
}

/// Feathers a normalized reveal front while keeping both endpoints fully covered.
fn reveal(distance: f32, progress: f32) -> f32 {
    let feather = track.transition.z * 0.2;
    let edge = mix(-feather, 1.0 + feather, progress);
    if feather <= 0.0 { return step(distance, edge); }
    return 1.0 - smoothstep(edge - feather, edge + feather, distance);
}

/// Composites a track's chosen pair before drawing any higher tracks or captions.
fn composite(v: Vertex) -> vec4f {
    let effect = u32(track.frame.w);
    let p = track.frame.z;
    if effect == 0u || p <= 0.0 { return sample_clip(current_picture, v.uv, track.main); }
    if p >= 1.0 { return sample_clip(incoming_picture, v.uv, track.incoming); }

    let direction = track.transition.xy;
    let strength = track.transition.w;
    let frame = track.frame.xy;
    if effect == 4u && strength > 0.0 {
        let radius = 0.05 * strength * (4.0 * p * (1.0 - p)) * min(frame.x, frame.y) / frame;
        return mix(blurred_clip(current_picture, v.uv, track.main, radius),
            blurred_clip(incoming_picture, v.uv, track.incoming, radius), p);
    }
    if effect == 6u || effect == 7u {
        let project_direction = direction / frame;
        let travel = project_direction / max(abs(project_direction.x), abs(project_direction.y));
        let incoming_uv = v.uv + travel * (1.0 - p);
        let b = sample_in_frame(incoming_picture, incoming_uv, track.incoming);
        if effect == 6u {
            return sample_in_frame(current_picture, v.uv - travel * p, track.main) + b;
        }
        if all(incoming_uv >= vec2f(0.0)) && all(incoming_uv < vec2f(1.0)) { return b; }
        return sample_clip(current_picture, v.uv, track.main);
    }
    if effect == 8u || effect == 9u {
        let center = v.uv - 0.5;
        let growth = 3.0 * strength;
        var outgoing_scale = 1.0 + growth * p;
        var incoming_scale = 1.0 + growth * (1.0 - p);
        if effect == 8u { incoming_scale = 1.0 / incoming_scale; }
        else { outgoing_scale = 1.0 / outgoing_scale; }
        return mix(sample_in_frame(current_picture, 0.5 + center / outgoing_scale, track.main),
            sample_in_frame(incoming_picture, 0.5 + center / incoming_scale, track.incoming), p);
    }

    let a = sample_clip(current_picture, v.uv, track.main);
    let b = sample_clip(incoming_picture, v.uv, track.incoming);
    let coverage = mix(a.a, b.a, p);
    switch effect {
        case 2u: {
            let boost = 1.0 + 4.0 * p * (1.0 - p);
            return vec4f(min(mix(a.rgb, b.rgb, p) * boost, vec3f(coverage)), coverage);
        }
        case 3u: {
            return vec4f(max(a.rgb * (1.0 - p), b.rgb * p), coverage);
        }
        case 5u: {
            let dip = vec4f(track.color.rgb * coverage, coverage);
            if p < 0.5 { return mix(a, dip, 2.0 * p); }
            return mix(dip, b, 2.0 * p - 1.0);
        }
        default: {}
    }

    let extent = 0.5 * frame / max(frame.x, frame.y);
    let point = (v.uv * 2.0 - 1.0) * extent;
    let axis = dot(direction, point);
    let reach = dot(abs(direction), extent);
    var progress = p;
    switch effect {
        case 10u: { progress = reveal(0.5 + 0.5 * axis / reach, p); }
        case 11u: {
            let angle = atan2(point.x, -point.y + 0.000001) - atan2(direction.y, direction.x);
            progress = reveal(fract(1.0 + angle / 6.28318530718), p);
        }
        case 12u: { progress = reveal(abs(axis) / reach, p); }
        case 13u: { progress = reveal(length(point) / length(extent), p); }
        case 14u: {
            let perpendicular = vec2f(-direction.y, direction.x);
            let rotation = mat2x2f(direction.x, perpendicular.x, direction.y, perpendicular.y);
            let first_corner = abs(rotation * extent);
            let second_corner = abs(rotation * vec2f(extent.x, -extent.y));
            let radius = max(first_corner.x + first_corner.y, second_corner.x + second_corner.y);
            progress = reveal((abs(axis) + abs(dot(perpendicular, point))) / radius, p);
        }
        case 15u: {
            let perpendicular = vec2f(-direction.y, direction.x);
            progress = reveal(max(abs(axis) / reach,
                abs(dot(perpendicular, point)) / dot(abs(perpendicular), extent)), p);
        }
        default: {}
    }
    return mix(a, b, progress);
}

/// Draws the project-sized background texture.
@fragment fn fs(v: Vertex) -> @location(0) vec4f {
    return composite(v);
}

/// Maps output pixels back to the same media coordinates after background filtering.
@fragment fn overlay(v: Vertex) -> @location(0) vec4f {
    let pixel = v.position.xy;
    let uv = (pixel - track.viewport.xy) / track.frame.xy;
    if any(pixel < track.bounds.xy) || any(pixel >= track.bounds.zw)
        || any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0)) { return vec4f(0.0); }
    return composite(Vertex(v.position, uv));
}
