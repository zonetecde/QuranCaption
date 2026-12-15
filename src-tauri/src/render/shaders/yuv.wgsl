// RGBA8 vers YUV420P BT.709 limité, avec les arrondis entiers de la conversion de référence.
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> planes: array<u32>;
var<workgroup> chroma: array<vec4i, 176>;

/// Regroupe quatre octets dans l'ordre des pixels de chaque plan.
fn pack(v: vec4i) -> u32 {
    let b = vec4u(clamp(v, vec4i(0), vec4i(255)));
    return b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u);
}

/// Convertit quatre pixels voisins et garde la précision intermédiaire des deux paires.
fn row(pos: vec2u, emit_y: bool) -> vec4i {
    var rgb: array<vec3i, 4>;
    var y: vec4i;
    for (var i = 0u; i < 4u; i++) {
        rgb[i] = vec3i(round(textureLoad(source, pos + vec2u(i, 0), 0).rgb * 255.0));
        y[i] = 16 + ((dot(rgb[i], vec3i(5983, 20127, 2032)) + 16640) >> 15u);
    }
    if emit_y { planes[(pos.y * textureDimensions(source).x + pos.x) / 4u] = pack(y); }
    let a = rgb[0] + rgb[1];
    let b = rgb[2] + rgb[3];
    let u = vec3i(-3298, -11094, 14392);
    let v = vec3i(14392, -13073, -1320);
    return (vec4i(dot(a,u), dot(b,u), dot(a,v), dot(b,v)) + vec4i(512)) >> vec4u(10);
}

/// Filtre bicubique vertical symétrique sur huit lignes, avec trois lignes de garde de chaque côté.
fn filtered(i: u32) -> vec4i {
    let value = (chroma[i + 24u] + chroma[i + 32u]) * 1786
              + (chroma[i + 16u] + chroma[i + 40u]) * 492
              - (chroma[i + 8u] + chroma[i + 48u]) * 172
              - (chroma[i] + chroma[i + 56u]) * 58;
    return vec4i(128) + ((value + vec4i(131072)) >> vec4u(18));
}

/// Chaque groupe traite une tuile 32 × 16, puis écrit les plans U et V sans chevauchement.
@compute @workgroup_size(8,16)
fn convert(@builtin(global_invocation_id) id: vec3u,
           @builtin(local_invocation_index) lane: u32, @builtin(workgroup_id) group: vec3u) {
    let size = textureDimensions(source);
    let x = id.x * 4u;
    if x < size.x {
        chroma[lane + 24u] = row(vec2u(x, min(id.y, size.y - 1u)), id.y < size.y);
        if lane < 48u {
            let below = lane >= 24u;
            let y = clamp(i32(id.y) + select(-3, 13, below), 0, i32(size.y) - 1);
            chroma[lane + select(0u, 128u, below)] = row(vec2u(x, u32(y)), false);
        }
    }
    workgroupBarrier();
    let dst = group.xy * vec2u(4,8) + vec2u(lane % 4u, lane / 4u);
    if lane < 32u && dst.x < size.x / 8u && dst.y < size.y / 2u {
        let i = (lane / 4u) * 16u + (lane % 4u) * 2u;
        let a = filtered(i);
        let b = filtered(i + 1u);
        let n = size.x * size.y;
        let offset = n / 4u + dst.y * (size.x / 8u) + dst.x;
        planes[offset] = pack(vec4i(a.xy,b.xy));
        planes[offset + n / 16u] = pack(vec4i(a.zw,b.zw));
    }
}
