import forehand from './coachArt/forehand.webp?inline'
import forehandStep from './coachArt/forehandStep.png?inline'
import type { ForehandStance } from './forehandStance'
import backhand from './coachArt/backhand.webp?inline'
import serve from './coachArt/serve.webp?inline'
import dink from './coachArt/dink.webp?inline'
import backDink from './coachArt/backDink.webp?inline'
import type { FormStroke } from './strokeReference'

type Point = [number, number]
type Axis = [Point, Point]
type Sheet = { image: string; width: number; height: number }
type Pose = {
  sheet: Sheet
  windows: [x: number, y: number, width: number, height: number][]
  center: number
  floor: number
  shoulders: Axis
  hips: Axis
  wrist: Point
  turn: number
  pelvis: number
}

// Each source sheet is laid out in reading order, from preparation
// through contact to the end of the swing. Coordinates are in sheet
// pixels and never enter the live tracking or the scoring pipeline.
// The reference axes span the visible torso at shoulder and hip height.
// Anchor the wrist to the orange band even when it crosses one of the axes.
function cell(
  image: string,
  index: number,
  center: number,
  floor: number,
  shoulders: Axis,
  hips: Axis,
  wrist: Point,
  turn = 0,
  pelvis = 0,
): Pose {
  const sheet = { image, width: 1024, height: 1536 }
  return {
    sheet,
    windows: [[(index % 2) * 512, Math.floor(index / 2) * 768, 512, 768]],
    center,
    floor,
    shoulders,
    hips,
    wrist,
    turn,
    pelvis,
  }
}
const poses: Record<FormStroke, [Pose, Pose, Pose, Pose]> = {
  forehand: [
    cell(
      forehand,
      0,
      250,
      706,
      [
        [181, 199],
        [322, 187],
      ],
      [
        [182, 369],
        [322, 363],
      ],
      [215, 370],
    ),
    cell(
      forehand,
      1,
      790,
      714,
      [
        [731, 206],
        [806, 185],
      ],
      [
        [769, 370],
        [878, 360],
      ],
      [681, 326],
      -0.96,
      -0.64,
    ),
    cell(
      forehand,
      2,
      271,
      1500,
      [
        [181, 970],
        [316, 930],
      ],
      [
        [212, 1148],
        [345, 1136],
      ],
      [172, 1131],
      -0.28,
      -0.1,
    ),
    cell(
      forehand,
      3,
      736,
      1502,
      [
        [654, 954],
        [774, 932],
      ],
      [
        [668, 1154],
        [795, 1147],
      ],
      [794, 943],
      0.38,
      0.25,
    ),
  ],
  backhand: [
    cell(
      backhand,
      0,
      263,
      737,
      [
        [189, 245],
        [337, 236],
      ],
      [
        [191, 426],
        [330, 423],
      ],
      [219, 424],
    ),
    cell(
      backhand,
      1,
      755,
      738,
      [
        [738, 244],
        [799, 228],
      ],
      [
        [661, 413],
        [744, 409],
      ],
      [866, 431],
      1.02,
      0.67,
    ),
    cell(
      backhand,
      2,
      245,
      1515,
      [
        [228, 979],
        [291, 963],
      ],
      [
        [195, 1159],
        [267, 1154],
      ],
      [328, 1174],
      0.84,
      0.46,
    ),
    cell(
      backhand,
      3,
      793,
      1518,
      [
        [767, 945],
        [859, 954],
      ],
      [
        [752, 1150],
        [854, 1152],
      ],
      [712, 935],
      -0.18,
      -0.1,
    ),
  ],
  serve: [
    cell(
      serve,
      0,
      235,
      733,
      [
        [178, 188],
        [309, 185],
      ],
      [
        [180, 379],
        [296, 375],
      ],
      [164, 340],
    ),
    cell(
      serve,
      1,
      775,
      727,
      [
        [707, 194],
        [838, 200],
      ],
      [
        [716, 361],
        [844, 359],
      ],
      [643, 330],
      -0.48,
      -0.35,
    ),
    cell(
      serve,
      2,
      251,
      1496,
      [
        [190, 957],
        [318, 939],
      ],
      [
        [192, 1119],
        [319, 1116],
      ],
      [241, 1139],
      -0.2,
      -0.08,
    ),
    cell(
      serve,
      3,
      728,
      1498,
      [
        [688, 934],
        [784, 938],
      ],
      [
        [696, 1135],
        [803, 1131],
      ],
      [807, 945],
      0.39,
      0.29,
    ),
  ],
  dink: [
    cell(
      dink,
      0,
      266,
      745,
      [
        [187, 220],
        [341, 209],
      ],
      [
        [188, 395],
        [345, 387],
      ],
      [217, 399],
    ),
    cell(
      dink,
      1,
      796,
      741,
      [
        [689, 246],
        [832, 207],
      ],
      [
        [731, 412],
        [863, 406],
      ],
      [650, 434],
      -0.12,
      -0.04,
    ),
    cell(
      dink,
      2,
      274,
      1505,
      [
        [173, 1000],
        [319, 960],
      ],
      [
        [212, 1167],
        [346, 1157],
      ],
      [170, 1193],
      -0.1,
      -0.03,
    ),
    cell(
      dink,
      3,
      787,
      1506,
      [
        [687, 967],
        [833, 940],
      ],
      [
        [721, 1154],
        [850, 1148],
      ],
      [665, 1130],
      -0.05,
      -0.01,
    ),
  ],
  backDink: [
    cell(
      backDink,
      0,
      255,
      742,
      [
        [179, 233],
        [334, 228],
      ],
      [
        [180, 418],
        [325, 418],
      ],
      [208, 409],
    ),
    cell(
      backDink,
      1,
      752,
      743,
      [
        [678, 251],
        [813, 217],
      ],
      [
        [661, 402],
        [787, 395],
      ],
      [783, 458],
      0.22,
      0.08,
    ),
    cell(
      backDink,
      2,
      247,
      1510,
      [
        [176, 991],
        [310, 961],
      ],
      [
        [167, 1165],
        [289, 1160],
      ],
      [276, 1187],
      0.17,
      0.06,
    ),
    cell(
      backDink,
      3,
      755,
      1510,
      [
        [673, 990],
        [805, 963],
      ],
      [
        [664, 1160],
        [800, 1158],
      ],
      [773, 1158],
      0.08,
      0.02,
    ),
  ],
}

// The step-in sheet has its own foot positions and arm path. Do not align it
// by reusing the open stance landmarks or by centring on the paddle.
const stepPoses: [Pose, Pose, Pose, Pose] = [
  cell(
    forehandStep,
    0,
    252,
    697,
    [
      [181, 197],
      [323, 186],
    ],
    [
      [182, 367],
      [322, 360],
    ],
    [213, 368],
  ),
  cell(
    forehandStep,
    1,
    794,
    694,
    [
      [754, 194],
      [800, 188],
    ],
    [
      [802, 378],
      [891, 380],
    ],
    [679, 292],
    -1.09,
    -0.83,
  ),
  cell(
    forehandStep,
    2,
    289,
    1469,
    [
      [195, 971],
      [315, 918],
    ],
    [
      [262, 1134],
      [388, 1119],
    ],
    [186, 1135],
    -0.38,
    -0.25,
  ),
  cell(
    forehandStep,
    3,
    741,
    1476,
    [
      [656, 945],
      [764, 927],
    ],
    [
      [679, 1138],
      [795, 1123],
    ],
    [781, 934],
    0.38,
    0.27,
  ),
]

export function portrait(stroke: FormStroke, frame: number, stance: ForehandStance = 'open') {
  const pose = stroke === 'forehand' && stance === 'step' ? stepPoses[frame] : poses[stroke][frame]
  const scale = 250 / 720
  const x = 164 - pose.center * scale,
    y = 262 - pose.floor * scale
  const locate = ([px, py]: Point): Point => [x + px * scale, y + py * scale]
  const line = ([a, b]: Axis): Axis => [locate(a), locate(b)]
  return {
    ...pose,
    transform: `translate(${x} ${y}) scale(${scale})`,
    shoulders: line(pose.shoulders),
    hips: line(pose.hips),
    wrist: locate(pose.wrist),
  }
}
