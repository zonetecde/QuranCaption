struct Clip {
    key: vec4f,
    mix: vec4f,
    place: vec4f,
    source: vec4f,
    scale: vec4f,
    crop: vec4f,
}
struct VideoTrack {
    frame: vec4f,
    main: Clip,
    incoming: Clip,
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
fn sample_clip(image: texture_2d<f32>, uv: vec2f, clip: Clip) -> vec4f {
    let pos = media_uv(uv, clip);
    if any(pos < clip.crop.xy) || any(pos >= clip.crop.zw) { return vec4f(0.0); }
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

/// Mélange deux clips d'une même piste avant de poser le résultat sur les pistes inférieures.
@fragment fn fs(v: Vertex) -> @location(0) vec4f {
    var rgba = sample_clip(current_picture, v.uv, track.main);
    if track.frame.z > 0.0 {
        rgba = mix(rgba, sample_clip(incoming_picture, v.uv, track.incoming), track.frame.z);
    }
    return vec4f(rgba.rgb * track.frame.w, rgba.a);
}
