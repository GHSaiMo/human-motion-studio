// Pattern pieces on Muse's bind surface, in mm. These use the same filtered
// edge and seam functions as the other fitted cuts in runwayOutfit.
export const atelierPanels = /* glsl */ `
  void yogaFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish) {
    float x = abs(p.x), y = p.y, z = p.z;
    float front = smoothstep(29., 77., z);
    vec3 pale = vec3(.692,.541,.743);
    vec3 lilac = vec3(.43,.308,.534);
    vec3 plum = vec3(.092,.062,.132);
    vec3 panel;
    if (y < 961.) {
      // High waist, a double-knit rib and curved side gussets.
      float cuff = uFootwear ? 112. : 48.;
      float waist = 921. + 9. * smoothstep(0., 103., x);
      float v = waist - y;
      float edge = min(v, y - cuff);
      coverage = smoothstep(-aa, aa, edge) * coutureEdge(x - 241., aa);
      float centre = 157. - .09 * max(0.,y - 178.) - .092 * max(0.,y - 335.);
      float outer = smoothstep(0., 28., x - centre);
      float axis = z - 27. - 17. * sin((y - 290.) * .008);
      float arc = axis - 15. - 23. * sin(.01 * y);
      float side = smoothstep(-1., 3., arc) * outer;
      float gusset = coutureBand(arc + 13., 13., aa) * outer;
      float piping = coutureBand(arc, 1.3, aa) * outer;
      float rise = v - 64. + 29. * smoothstep(0., 105., x);
      float band = coutureEdge(rise, aa);
      float stitch = max(coutureBand(rise, 1.4, aa), coutureBand(edge - 5., 1., aa));
      panel = mix(plum, vec3(.114,.081,.157), side);
      panel = mix(panel, vec3(.18,.12,.245), gusset);
      panel = mix(panel, vec3(.34,.226,.403), piping);
      panel = mix(panel, vec3(.071,.044,.10), band);
      panel = mix(panel, vec3(.32,.209,.409), .8 * stitch);
      finish = .81;
    } else {
      // Scoop neck in front and two crossing straps over the shoulder blades.
      float edge = mix(1082., 1143. + 64. * smoothstep(5., 75., x), front);
      edge -= front * 84. * smoothstep(79., 129., x);
      float bottom = 1011. + 8. * smoothstep(0., 113., x);
      float d = min(edge - y, y - bottom);
      float crossBack = min(76., abs(y - 1166.) * .92);
      float shoulder = mix(crossBack, 76., smoothstep(-30., 8., z));
      float straps = 15. - abs(x - shoulder);
      d = max(d, min(straps, y - 1068.));
      d = min(d, 146. - x);
      coverage = smoothstep(-aa, aa, d);
      float border = coutureBand(d - 4., 3., aa);
      float band = coutureEdge(y - bottom - 26., aa);
      float inset = smoothstep(72., 99., x - 15. * sin(.023 * y));
      panel = mix(lilac, vec3(.26,.16,.35), inset);
      panel = mix(panel, plum, band);
      float seam = coutureBand(y - bottom - 20., 1.5, aa);
      float gusset = y - 1038. - .0074 * (x - 35.) * (x - 35.);
      float accent = coutureBand(gusset, 1.25, aa) * front;
      panel = mix(panel, pale, max(border, max(seam, accent)));
      panel *= 1. + .035 * cos(1.3 * x) * (1. - smoothstep(.6,1.5,aa));
      finish = .73;
    }
    color = mix(color, panel, coverage);
  }

  void parisFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y, z = p.z;
    float front = smoothstep(32., 79., z);
    float a = atan(x, z - 32.);
    float chest = 1122. + 32. * smoothstep(0.,58.,x) - 67. * smoothstep(67.,130.,x);
    float edge = mix(1082., chest, front) - y;
    float frill = 2.1 * cos(51. * a);
    float straps = 12. - abs(x - 82. - .125 * (y - 1130.));
    float strap = smoothstep(-aa, aa, straps + 2.45 * sin(.4 * y)) * smoothstep(1056., 1078., y);
    float choker = y - 1257. - 25. * (1. - smoothstep(0., 59., z));
    float neck = coutureBand(choker, 9., aa);
    float lace = coutureBand(edge - 1. - frill, 13., aa);
    float seam = max(coutureBand(edge - frill + 10., 1., aa), coutureBand(edge - frill - 12., 1., aa));
    strap *= coutureEdge(edge + 8., aa);
    float band = max(strap, lace);
    coverage = max(neck, max(band, smoothstep(-aa, aa, edge))) * coutureEdge(x - 136., aa);
    vec3 navy = vec3(.016,.016,.039);
    vec3 rose = vec3(.736,.37,.488);
    vec3 ivory = vec3(.974,.947,.917);
    float stay = x - 38. - .00076 * (y - 949.) * (y - 949.);
    float welt = max(coutureBand(stay, 3., aa), coutureBand(stay - 6.5, 1., aa));
    vec3 panel = mix(navy, vec3(.041,.033,.078), smoothstep(0.,3.,stay));
    panel *= 1. - .51 * welt;
    // Satin lacing and warm brass eyelets down the front of the corselet.
    float row = mod(y - 870., 38.) - 19.;
    float ring = length(vec2(x - 18., row));
    float v = smoothstep(866.,882.,y) * coutureEdge(y - 1044., aa) * front;
    float cord = coutureBand(abs(row) + x * (19. / 18.) - 19., 3., aa) * coutureEdge(x - 18., aa);
    panel = mix(panel, rose, v * max(cord, coutureBand(x - 23., 1.1, aa)));
    hardware = v * coutureBand(ring - 3., 1.5, aa);
    panel = mix(panel, vec3(.75,.42,.165), hardware);
    float fold = .86 + .13 * sin(51. * a + .1 * edge);
    panel = mix(panel, ivory * fold, band);
    panel = mix(panel, rose, max(seam, strap * coutureBand(straps - 10., 2.9, aa)));
    panel = mix(panel, mix(navy, rose, coutureBand(abs(choker) - 7., 1.2, aa)), neck);
    finish = mix(.43, .73, band);
    color = mix(color, panel, coverage);
  }
`;
