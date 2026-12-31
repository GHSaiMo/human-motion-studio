// Coordinates follow the unposed skin in millimetres. All three costumes
// share the same filtered edges as the original fitted wardrobe panels.
export const stagePanels = /* glsl */ `
  void cheerFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish) {
    float x = abs(p.x), y = p.y;
    float front = smoothstep(20., 71., p.z);
    float neck = mix(1128., 1144., front) + 1.08 * x;
    float hem = y - 1006. - .115 * x;
    float cut = min(neck - y, min(hem, 140. - x));
    float arm = 112. + 20. * smoothstep(1128., 1200., y) - x;
    float side = 1099. - y + .36 * (132. - x);
    float roundCorner = max(0., 27. - abs(arm - side));
    cut = min(cut, max(arm, side) + roundCorner * roundCorner / 108.);
    coverage = smoothstep(-aa, aa, cut);

    vec3 red = vec3(.645,.006,.035);
    vec3 navy = vec3(.009,.022,.069);
    vec3 white = vec3(.985,.962,.924);
    float v = y - 1051. - .36 * x;
    float binding = coutureEdge(cut - 26., aa);
    float chevron = max(coutureBand(v, 10., aa), coutureBand(hem - 14., 9., aa));
    vec3 knit = mix(red, white, smoothstep(-aa, aa, v));
    knit = mix(knit, red, binding);
    knit = mix(knit, navy, max(chevron, coutureBand(cut - 3., 3., aa)));
    knit = mix(knit, white, max(coutureBand(v, 3., aa), coutureBand(cut - 9., 3., aa)));

    // Fold the angular coordinate around a single point of a five-point star.
    vec2 q = vec2(x, y - 1106.);
    float a = abs(mod(atan(q.x, q.y) + .628319, 1.256637) - .628319);
    float mark = length(q) * cos(a - 1.256637);
    knit = mix(knit, red, coutureEdge(mark - 12.7, .6 * aa));
    knit = mix(knit, white, coutureEdge(mark - 9.6, .6 * aa));
    knit = mix(knit, navy, coutureEdge(mark - 8.1, .6 * aa));
    finish = mix(.68, .42, coutureEdge(mark - 12.7, aa));
    color = mix(color, knit, coverage);
  }

  void patrolFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y;
    float front = smoothstep(30., 69., p.z);
    float arm = .675 * (x - 145.) + .738 * (1186. - y);
    float cuff = 113. - arm;
    float hem = y - 961. - .16 * x;
    float neck = min(1258., 1119. + 2.30 * x);
    float opening = mix(1265., neck, front) - y;
    float edge = min(opening, min(hem, max(cuff, 143. - x)));
    coverage = smoothstep(-aa, aa, edge);

    vec3 blue = vec3(.022,.058,.146);
    vec3 black = vec3(.005,.008,.019);
    vec3 gold = vec3(.869,.493,.135);
    float sleeve = smoothstep(143., 164., x);
    float seam = coutureBand(x - 53. - .0009 * (y - 975.) * (y - 975.), 1.4, aa);
    vec3 fabric = blue * (1. - .34 * seam - .41 * smoothstep(100., 150., x) * (1. - sleeve));
    float placket = coutureEdge(x - 11., aa) * front;
    float fall = 1119. + 2.3 * x - y;
    float lapel = min(fall, min(98. - x + .13 * (y - 1217.), 1.30 * (y - 1118.) - x));
    float blackTrim = max(coutureEdge(hem - 12., aa), coutureEdge(cuff - 26., aa) * sleeve);
    float collar = max(smoothstep(-aa, aa, lapel) * front, coutureEdge(opening - 16., aa));
    fabric = mix(fabric, black, max(blackTrim, max(collar, .65 * placket)));
    // Welt pockets below the pin-on shield and name bar.
    vec2 pocket = vec2(abs(x - 78.) - 31., abs(y - 1099. - .20 * abs(x - 78.)) - 9.);
    float flap = coutureEdge(max(pocket.x, pocket.y), aa) * front;
    fabric = mix(fabric, vec3(.012,.022,.055), flap);
    float studs = coutureEdge(length(vec2(x, mod(y - 997., 41.) - 20.5)) - 5.8, aa);
    studs *= front * coutureEdge(y - 1107., aa);
    studs = max(studs, coutureEdge(length(vec2(x - 78., y - 1099.)) - 3.8, aa) * flap);
    float braid = max(coutureBand(cuff - 8., 2.1, aa), coutureBand(cuff - 17., 1.4, aa)) * sleeve;
    float trim = coutureBand(fall - 4.2, 1.15, aa) * collar * front;
    hardware = max(max(studs, braid), trim) * coverage;
    finish = mix(.62 - .22 * blackTrim, .24, hardware);
    color = mix(color, mix(fabric, gold, hardware), coverage);
  }

  void devilFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y, z = p.z;
    float front = smoothstep(25., 95., z);
    float bust = 1106. + 49. * smoothstep(0., 61., x) - 63. * smoothstep(62., 131., x);
    float upper = mix(1073., bust, front) - y;
    float hem = mix(655. + 1.15 * max(0., x - 23.), 672. + 1.68 * max(0., x - 17.), front);
    float width = mix(176., 137., smoothstep(896., 1090., y));
    float side = x - (52. + .0011 * (y - 917.) * (y - 917.));
    float arc = length(vec2((x - 121.) * 1.47, y - 939.)) - 70.;
    float edge = min(min(upper, y - min(875., hem)), min(width - x, arc));
    float collar = y - 1250. - 26. * (1. - smoothstep(-10., 48., z));
    float choker = coutureBand(collar, 11., aa) * coutureEdge(x - 66., aa);
    float stay = abs(y - 1245. + 1.54 * x);
    float strap = coutureBand(stay, 6., aa) * front * smoothstep(1124., 1144., y);
    float straps = max(choker, strap);
    coverage = max(straps, smoothstep(-aa, aa, edge));
    vec3 black = vec3(.008,.0038,.012);
    vec3 scarlet = vec3(.54,.003,.027);
    float cup = y - 1016. - .007 * (x - 51.) * (x - 51.);
    float satin = max(smoothstep(-aa, aa, cup), smoothstep(-aa, aa, -side));
    vec3 fabric = mix(black, mix(vec3(.20,.003,.019), scarlet, front), satin);
    float binding = max(coutureBand(cup, 5., aa), coutureBand(edge - 6., 6., aa));
    float rib = coutureBand(side, 3.5, aa) * coutureEdge(cup, aa);
    fabric = mix(fabric, black, max(straps, max(binding,rib)));
    float piping = max(coutureBand(edge - 10., 1.4, aa), coutureBand(abs(collar) - 8., 1.3, aa) * choker);
    fabric = mix(fabric, vec3(.80,.009,.029), piping);
    // Alternating satin ties, paired eyelets and a tapered velvet centre panel.
    float waist = smoothstep(808., 844., y) * coutureEdge(cup + 4., aa) * front;
    float panel = 16. + .00055 * (y - 920.) * (y - 920.);
    float row = mod(y - 834., 31.) - 15.5;
    float eyelet = length(vec2(x - panel, row));
    float cord = coutureBand(abs(row) + 15.5 * x / panel - 15.5, 2.4, aa);
    fabric = mix(fabric, black, waist * coutureEdge(x - panel - 7., aa));
    fabric = mix(fabric, scarlet, waist * coutureEdge(x - panel, aa) * cord);
    hardware = max(waist * coutureBand(eyelet - 3.6, 1.6, aa),
                   coutureBand(stay, 5.9, aa) * coutureBand(y - 1172., 3., aa) * front) * coverage;
    float gloss = .34 + .095 * (1. - front) + .12 * binding;
    finish = mix(gloss, .23, hardware);
    color = mix(color, mix(fabric, vec3(.92,.54,.184), hardware), coverage);
  }
`;
