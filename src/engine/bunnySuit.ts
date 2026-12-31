// Opaque black satin in bind-space millimetres. Evaluate the same cut on
// both parts of the Muse skin so the panels meet exactly at the hip seam.
export const bunnySuit = /* glsl */ `
  void bunnyFabric(vec3 p, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y, z = p.z;
    float aa = clamp(.46 * length(fwidth(p)), .32, 2.4);
    coverage = 0.;
    finish = .45;
    hardware = 0.;
    if (y < 620. || y > 1185. || x > 175. || (y > 1040. && x > 139.)) return;

    // Sweetheart neckline, straight back, and a curved leg binding.
    float front = smoothstep(38., 105., z);
    float cup = 1122. + 34. * smoothstep(0., 60., x) - 44. * smoothstep(68., 136., x);
    float neckline = mix(1082., cup, front) - 18. * smoothstep(120., 145., x);
    float high = 683. + 108. * smoothstep(18., 136., x);
    float low = 663. + 128. * smoothstep(38., 162., x);
    float hem = mix(low, high, smoothstep(-15., 84., z));
    float edge = min(neckline - y, y - hem);
    coverage = smoothstep(-aa, aa, edge);
    color *= 1. - .15 * exp(-abs(edge) / 3.);
    if (coverage < .001) return;

    // Curved princess seams, satin piping and soft highlights on the
    // raised welts. Keep the centre panel continuous over the waist.
    float princess = x - (38. + .00072 * (y - 939.) * (y - 939.));
    float seam = min(abs(princess), abs(z - 24.) + 2. * max(0., 85. - x));
    float binding = coutureBand(edge - 4.5, 4., aa);
    float stitch = coutureBand(edge - 8., .72, aa);
    float cord = coutureBand(seam, 1.95, aa);
    float glint = coutureBand(seam - 2.45, .72, aa);
    float side = smoothstep(0., 10., princess);
    vec3 fabric = mix(vec3(.012, .0105, .016), vec3(.0075, .0064, .010), side);
    fabric *= 1. - .40 * exp(-seam * .18);
    fabric += vec3(.012, .011, .016) * (glint + .75 * stitch);
    fabric = mix(fabric, vec3(.004, .0035, .006), max(cord, binding));
    finish = mix(.42 + .055 * side, .33, max(cord, binding));

    // Three satin buttons with a fine warm-metal rim.
    float dy = y - 947.;
    vec2 button = vec2(p.x, dy - 43. * clamp(floor(dy / 43. + .5), -1., 1.));
    float radius = length(button);
    float stud = coutureEdge(radius - 6.2, aa) * front;
    hardware = coutureBand(radius - 5.45, .8, aa) * front;
    vec3 pearl = vec3(.009, .008, .012) + .14 * exp(-.23 * dot(button - vec2(-1.4, 2.), button - vec2(-1.4, 2.)));
    fabric = mix(fabric, pearl, stud);
    fabric = mix(fabric, vec3(.31, .216, .12), hardware);
    finish = mix(finish, .24, max(stud, hardware));
    color = mix(color, fabric, coverage);
  }
`;
