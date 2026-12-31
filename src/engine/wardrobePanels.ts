import { atelierPanels } from './atelierPanels';
import { stagePanels } from './stagePanels';
import type { OutfitPreset } from '../config/presets';

// One shader program covers the fitted cuts. All dimensions are taken on
// the unposed figure in millimetres, including the seam between skin meshes.
export const fittedCuts = {
  lace: 1, bunny: 2, slip: 3, queen: 4, feline: 5, agent: 6,
  'french-maid': 7, yoga: 8, cheer: 9, devil: 10, police: 11,
} satisfies Record<NonNullable<OutfitPreset['bodysuit']>, number>;

export const panelUniforms = /* glsl */ `
  uniform int uCut;
  #define uCouture (uCut != 0)
  #define uBunny (uCut == ${fittedCuts.bunny})
  #define royalCut (uCut == ${fittedCuts.queen})
  #define felineCut (uCut == ${fittedCuts.feline})
  #define devilCut (uCut == ${fittedCuts.devil})
  #define policeCut (uCut == ${fittedCuts.police})
  #define tacticalCut (uCut == ${fittedCuts.agent})
`;

// The two skin meshes meet at a narrow ring of triangles at 805 mm.
// Smooth the back panel's slope across this ring before skinning. Only
// the cloth's shading normal changes, never the figure or its weights.
export const fittedNormal = /* glsl */ `
  if (uBunny || devilCut || felineCut || tacticalCut || uCut == ${fittedCuts.yoga}) {
    float dy = position.y * 1000. - 805.;
    float back = 1. - smoothstep(-.050, -.006, position.z);
    float amount = back * (1. - smoothstep(7., 43., abs(dy)));
    objectNormal.y = mix(objectNormal.y, .17 + .008 * dy, amount);
  }
`;

export const wardrobePanels = /* glsl */ `
  uniform bool uFootwear;
  ${atelierPanels}
  ${stagePanels}

  // Long gloves and cuffs follow the arm axis, rather than the height
  // above the floor. The fingers stay articulated by their original joints.
  void gloveFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float d = (abs(p.x) - 260.) * .69 + (1075. - p.y) * .72;
    float cuff = d - (royalCut ? -32. : devilCut ? 22. : felineCut ? 37. : 145.);
    float rim = coutureBand(cuff - 6., 2.2, aa);
    coverage = smoothstep(-aa, aa, cuff);
    if (tacticalCut) {
      float finger = .74 * (p.z - 216.) - .5 * (p.y - 852.);
      coverage *= coutureEdge(finger, aa);
      rim = max(rim, coutureBand(cuff - 33., 3., aa));
    }
    finish = felineCut ? .33 : royalCut ? .52 : .58;
    hardware = rim * coverage;
    vec3 trim = royalCut ? vec3(.76,.41,.12) : felineCut ? vec3(.21,.066,.107) : vec3(.10,.116,.13);
    vec3 glove = vec3(.009,.007,.012) * (1. + .16 * sin(.4 * cuff) * exp(-abs(cuff - 13.) * .06));
    if (devilCut) {
      trim = vec3(.61,.008,.029);
      rim = max(coutureBand(cuff - 9., 8., aa), coutureBand(cuff - 24., 2., aa));
      finish = .36;
    }
    color = mix(color, mix(glove, trim, rim), coverage);
  }

  // Satin slip and velvet court dress. Only the bodice is fitted here:
  // the skirt is a separate simulated panel with a matching waist facing.
  void dressFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y, z = p.z;
    float front = smoothstep(30., 105., z);
    float a = atan(x, z - 29.);
    float u = 104. * a;
    if (royalCut && y > 1168.) {
      float chain = abs(y - 1203. - .011 * x * x - .18 * x);
      float clasp = length(vec2(x, y - 1203.));
      hardware = max(coutureBand(chain, 2.1, aa), coutureEdge(clasp - 5., aa)) * smoothstep(29., 51., z);
      coverage = hardware;
      finish = .28;
      color = mix(color, vec3(.85,.48,.124), coverage);
      return;
    }
    float cup = 1116. + 47. * smoothstep(0., 67., x) - 64. * smoothstep(66., 131., x);
    float edge = mix(1079., cup, front) - y - 14. * smoothstep(119., 145., x);
    float back = smoothstep(0., 48., 38. - z);
    edge = min(edge, mix(147., 138., smoothstep(1040., 1098., y)) - x);
    float d = x - (68. + .127 * (y - 1135.) - 14. * back);
    float strap = coutureBand(d, 4., aa) * smoothstep(1050., 1079., y);
    coverage = smoothstep(-aa, aa, edge);
    hardware = 0.;
    vec3 fabric;
    if (!royalCut) {
      // Scalloped inset with a repeating six-petal embroidered rosette.
      float wave = cos(.2856 * u);
      coverage = max(strap, smoothstep(-aa, aa, edge + 2.1 * wave));
      vec2 petal = vec2(mod(u + 11., 22.) - 11., edge - 11.);
      float blossom = length(petal) - 5.3 - 2.1 * cos(6. * atan(petal.y, petal.x));
      float embroidery = max(coutureBand(blossom, .94, aa), coutureBand(length(petal), 1.65, aa));
      float festoon = max(coutureBand(edge - 2. + 2.1 * wave, 2.7, aa),
                          coutureBand(edge - 21. - 2.8 * wave, 1.35, aa));
      float seam = y - (1024. + 15. * front * cos(x * .049));
      float pleat = sin(.151 * u + sin(.038 * y)) * exp(-abs(seam + 15.) / 69.);
      fabric = vec3(.815,.429,.451) * (1. + .08 * pleat);
      vec3 wine = vec3(.21,.022,.054);
      float lace = max(festoon, embroidery * coutureEdge(edge - 22., aa));
      fabric = mix(fabric, vec3(.57,.15,.22), coutureEdge(edge - 20., aa) * .52);
      fabric = mix(fabric, wine, max(lace, .82 * coutureBand(seam, 1.7, aa)));
      float binding = strap * coutureEdge(edge - 1., aa);
      fabric = mix(fabric, mix(wine, vec3(.84,.36,.41), coutureBand(d, 2.4, aa)), binding);
      hardware = binding * coutureBand(y - 1180., 2., aa) * front;
      finish = .45 + .18 * lace;
    } else {
      // Raised gilt stays converge at the waist. The deep velvet centre
      // panel is woven with a darker damask and inset with cabochons.
      float stay = x - (31. + .00091 * (y - 916.) * (y - 916.));
      float panel = smoothstep(1., 5., stay);
      float vine = sin(.153 * u + 1.26 * sin(.15 * y)) * cos(.13 * y - .11 * u);
      fabric = mix(vec3(.136,.0058,.024), vec3(.066,.002,.011), panel)
        * (1. + .19 * vine);
      float rib = max(coutureBand(stay, 1.55, aa), coutureBand(stay - 6.2, .75, aa));
      float band = max(coutureBand(edge - 3.8, 4., aa), coutureBand(edge - 15. - 2.9 * cos(.216 * u), 1.25, aa));
      float stud = length(vec2(x, mod(y - 894., 45.) - 22.5));
      float stones = coutureEdge(stud - 6., aa) * front * coutureEdge(y - 1058., aa);
      hardware = max(max(rib, band), max(stones * smoothstep(3.8, 5., stud), coutureBand(x, 1.4, aa)));
      hardware *= coverage;
      fabric = mix(fabric, vec3(.34,.003,.012), stones);
      fabric = mix(fabric, vec3(.81,.434,.124) * (.91 + .09 * cos(u * .42)), hardware);
      finish = mix(.71, .28, max(hardware, stones));
    }
    color = mix(color, fabric, coverage);
  }

  void bootFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x);
    float y = p.y;
    float z = p.z;
    float top = policeCut ? 408. + .14 * (x - 130.) : felineCut ? 542. + .14 * (x - 106.) + 21. * smoothstep(33., 119., z) : 327. + .13 * (x - 140.);
    float edge = top - y;
    coverage = smoothstep(-aa, aa, edge);
    float welt = coutureBand(edge - 11., 10., aa);
    float seam = coutureBand(z - 17., 2., aa) * smoothstep(115., 154., x);
    float line = max(coutureBand(edge - 19., 1.5, aa), seam * .35);
    vec3 leather = felineCut ? vec3(.009,.007,.014) : vec3(.015,.018,.022);
    leather *= .92 + .08 * cos(.24 * y + .051 * x + .068 * z) * exp(-abs(y - 84.) * .016);
    vec3 trim = felineCut ? vec3(.244,.062,.11) : vec3(.12,.13,.14);
    if (tacticalCut) {
      float tongue = x - (156. - .085 * max(0., y - 163.));
      float front = smoothstep(25., 49., z) * smoothstep(39., 80., y);
      float stitch = abs(mod(y - abs(tongue) * .78, 22.) - 11.);
      float laces = coutureBand(stitch, 2., aa) * coutureEdge(abs(tongue) - 21., aa);
      leather = mix(leather, vec3(.053,.063,.072), laces * front);
      line = max(line, coutureBand(abs(tongue) - 20., 1.75, aa) * front);
    }
    if (policeCut) {
      trim = vec3(.63,.36,.095);
      leather = vec3(.006,.007,.012);
    }
    leather = mix(leather, vec3(.004), .6 * welt);
    hardware = line * coverage;
    finish = mix((felineCut || policeCut) ? .315 : .5, .27, max(line, welt));
    color = mix(color, mix(leather, trim, line), coverage);
  }

  void suitFabric(vec3 p, float aa, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y, z = p.z;
    float front = smoothstep(42., 88., z);
    float width = mix(193., 137., smoothstep(970., 1100., y));
    float hem = mix(661. + 128. * smoothstep(33., 160., x), 681. + 114. * smoothstep(18., 137., x), front);
    float neck = mix(1097., 1130. + 26. * smoothstep(0., 64., x) - 64. * smoothstep(61., 132., x), front);
    float side = x - (47. + .0007 * (y - 918.) * (y - 918.));
    float trim = 0.;
    vec3 fabric;
    vec3 metal;
    if (felineCut) {
      float d = abs(x - 71. + .413 * (y - 1152.)) - 6.7;
      float strap = coutureEdge(d, aa) * smoothstep(30., 51., z) * smoothstep(1126., 1144., y) * coutureEdge(y - 1258., aa);
      float choker = coutureBand(y - 1258., 10.5, aa) * coutureEdge(x - 65., aa);
      float edge = min(min(neck - y, y - hem), width - x);
      coverage = max(max(strap, choker), smoothstep(-aa, aa, edge));
      float piping = max(coutureBand(edge - 5., 3., aa), coutureBand(side, 2., aa));
      float zip = coutureBand(x, 2.6, aa) * front * smoothstep(822., 861., y);
      metal = mix(vec3(.23,.05,.125), vec3(.77,.414,.136), zip);
      trim = max(zip * (.82 + .18 * sin(y * 1.12)), coutureBand(edge - 10., 1., aa));
      trim = max(trim, coutureBand(abs(y - 1258.) - 8., 1.15, aa) * choker);
      trim = max(trim, strap * coutureBand(y - 1171., 2.2, aa) * .79);
      float panel = smoothstep(1., 5., side);
      fabric = mix(vec3(.013,.009,.022), vec3(.005,.0045,.008), panel);
      fabric = mix(fabric, vec3(.004,.003,.006), max(max(strap, choker), piping));
      finish = .305 + .088 * panel + .106 * piping;
    } else {
      // Sleeveless graphite playsuit, zip front, webbing and double thigh strap.
      hem = 624. + .22 * (x - 93.);
      neck = mix(1261., 1148. + 2.8 * x, smoothstep(44., 71., z));
      neck = min(neck, 1261.);
      width -= 22. * smoothstep(1085., 1230., y);
      float edge = min(min(neck - y, y - hem), width - x);
      coverage = smoothstep(-aa, aa, edge);
      float cinch = coutureBand(y - 887., 20., aa);
      float belt = max(cinch, coutureBand(y - 920., 7., aa));
      float strap = p.x + .524 * (y - 1061.);
      float harness = coutureBand(strap, 14., aa) * smoothstep(874., 904., y);
      float panel = smoothstep(-2., 3., side);
      vec3 graphite = mix(vec3(.035,.042,.051), vec3(.012,.015,.02), panel);
      float twill = sin(.93 * x + 1.24 * y) * (1. - smoothstep(.42, 1.1, aa));
      fabric = graphite * (1. + .085 * twill);
      float seam = max(coutureBand(side, 2., aa), coutureBand(edge - 5., 4., aa));
      float buckle = max(abs(p.x) - 30., abs(y - 887.) - 15.);
      float zip = coutureBand(x, 2.5, aa) * front * smoothstep(900., 945., y);
      float stripe = coutureBand(abs(strap) - 10.5, 1.1, aa) * harness;
      float loop = coutureBand(mod(x + 18., 44.) - 22., 4., aa) * cinch;
      fabric = mix(fabric, vec3(.005,.006,.008), max(seam, max(belt, harness)));
      fabric = mix(fabric, vec3(.043,.052,.057), max(loop, stripe));
      trim = max(zip * (1. - harness), coutureBand(buckle, 3., aa) * front);
      metal = vec3(.31,.33,.35);
      float webbing = max(abs(strap) - 16., abs(y - 1069. - .41 * p.x) - 18.);
      trim = max(trim, coutureBand(webbing, 2.1, aa) * front);
      float leg = y + .166 * (x - 112.);
      float band = max(coutureBand(leg - 567., 10., aa), coutureBand(leg - 511., 8., aa)) * step(0., p.x);
      coverage = max(coverage, band);
      fabric = mix(fabric, vec3(.008,.009,.011), band);
      finish = mix(.52, .39, max(max(band,belt), harness));
    }
    hardware = trim * coverage;
    finish = mix(finish, .26, hardware);
    color = mix(color, mix(fabric, metal, trim), coverage);
  }

  void wardrobeFabric(vec3 p, inout vec3 color, out float coverage, out float finish, out float hardware) {
    float x = abs(p.x), y = p.y;
    float aa = clamp(.46 * length(fwidth(p)), .31, 2.6);
    coverage = 0.;
    hardware = 0.;
    finish = .5;
    bool highCollar = devilCut || uCut == ${fittedCuts['french-maid']};
    if (y > (highCollar ? 1295. : 1275.)) return;
    if (uCut == ${fittedCuts.yoga}) {
      yogaFabric(p, aa, color, coverage, finish);
    } else if (uCut == ${fittedCuts['french-maid']}) {
      if (y > 760.) parisFabric(p, aa, color, coverage, finish, hardware);
    } else if (uCut == ${fittedCuts.cheer}) {
      if (y > 980. && x < 156.) cheerFabric(p, aa, color, coverage, finish);
    } else if (policeCut) {
      if (y > 932.) patrolFabric(p, aa, color, coverage, finish, hardware);
      else if (uFootwear && y < 476.) bootFabric(p, aa, color, coverage, finish, hardware);
    } else if (x > 178. && (y > 910. || x > 290.)) {
      if (royalCut || devilCut || felineCut || tacticalCut) gloveFabric(p, aa, color, coverage, finish, hardware);
    } else if (devilCut) {
      if (y > 640.) devilFabric(p, aa, color, coverage, finish, hardware);
    } else if (royalCut || uCut == ${fittedCuts.slip}) {
      if (y > 762.) dressFabric(p, aa, color, coverage, finish, hardware);
    } else if (y < (felineCut ? 600. : 411.)) {
      if (uFootwear) bootFabric(p, aa, color, coverage, finish, hardware);
    } else {
      suitFabric(p, aa, color, coverage, finish, hardware);
    }
  }
`;
