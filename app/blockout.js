// Tripo -> Blender blockout -> Wan reference pipeline (Cars Redline).
// Why: text-to-video drifts identity (angle, color, wheels, wing morphs).
// Lock geometry first: Tripo makes the car mesh, Blender renders a grey
// blockout driver video with exact camera + motion, Wan VACE follows the
// driver depth while the gated start frame locks identity and look.
// Honest status: VACE route is a free community ZeroGPU space, quota
// limited and unproven end to end in Vima. Until a driver render exists,
// Vima falls back to gated start frame + judge, and says so in the UI.

export const VACE_ROUTE = {
  id: "vace",
  name: "Wan 2.1 VACE control",
  // rurrence-wan-vvce host died (404, verified Dec 28 cycle). Live route
  // is fffiloni Wan2.1-VACE-1.3B; schema read from its gradio_api/info
  // and probe-verified Dec 28: uploads + queue join accepted, anonymous
  // ZeroGPU quota rejected the job (error null), same as Wan i2v spaces.
  // Token paste in Backstage is the unlock; until then unproven.
  host: "fffiloni-wan2-1-vace-1-3b.hf.space",
  ep: "generate",
  // data: [output_gallery [], src_video driver, src_mask null,
  //   ref_image_1 gated frame, ref_2 null, ref_3 null, prompt, negative,
  //   shift 16, steps 25, context 1, guide 5, seed,
  //   height "832", width "480", fps "16", frames "81"]
  size: "480*832",
  free: true,
  proven: false,
  note: "Free ZeroGPU space, 1.3B, portrait 480x832, driver video plus gated reference frame. Anonymous quota rejects jobs; needs the HF token from Backstage. Without quota or a driver render, Vima uses gated start frame reference instead.",
};

// Backup engine checked Dec 28 10:55: srijaydeshpande
// motion_video_generator runs Wan2.1 VACE 14B but reference-images
// only (1-3 refs, 17/33/49 frames, portrait 480x832, ZeroGPU). No
// driver-video input, so it cannot follow the blockout; it is a
// reference-to-video fallback for a 3s hook if quota exists, never
// a substitute for the driver route. Same ZeroGPU quota pool.
export const BACKUP_ROUTE = {
  id: "vace14b-ref",
  name: "Wan 2.1 VACE 14B reference-only backup",
  host: "srijaydeshpande-motion-video-generator.hf.space",
  size: "480*832", maxFrames: 49, driverInput: false, free: true,
  note: "Reference images only, max 49 frames at 16fps, no driver video. Fallback hook only; blockout driver route stays primary.",
};

// Kaggle own-GPU route feasibility checked Dec 28 12:55: VACE 1.3B
// transformer is 2.15B params, BF16 GGUF 4.31GB, Q8 2.32GB
// (moonbox-dev/Wan2.1-VACE-1.3B-GGUF). The ~19GB figure from 11:55
// was the full repo with fp32 text encoder. On a free Kaggle T4
// 16GB: BF16 DiT + fp8 umt5-xxl with CPU offload + VAE tiling fits
// on paper. Unproven: no notebook run yet, driver+reference VACE
// conditioning in ComfyUI-GGUF or diffusers still to wire.
export const KAGGLE_ROUTE = {
  id: "vace-kaggle",
  name: "Wan 2.1 VACE 1.3B on free Kaggle T4",
  size: "480*832", driverInput: true, free: true, proven: false,
  note: "Own quota, no ZeroGPU pool, no token paste. Notebook kaggle/kaggle_vace_c63.ipynb ready Dec 28 13:55: depth control from driver (clay RGB plus all-white mask is not a trained VACE modality), gated reference identity, 49 frames 480x832 fp16, per-leg checkpoint, fail-closed ref gate. Gate-passed matte black ref made Dec 28 (geometry-locked driver-frame edit, own-eyes pass; flaws full-width neon light bar, boxy buildings, tight front margin, about 38 percent empty road, identity only, depth framing governs output). Dec 28 14:55: VIMA_LEG single-leg proof plus VIMA_DEPTH_ONLY depth judge gate, segmented taillight prompt, stale-script gated zip rebuilt. Leg 1 proof RAN Dec 28 14:55 cycle: first photoreal clip c63-leg1-vace.mp4 480x832 49f 3.06s, black sedan rear three-quarter segmented red taillights wet reflections no text, but far below Porsche bar: crushed black underexposed, car low with bottom half empty wet road, no readable diecast windowsill hook or scale-grow illusion, buildings vanished to black with thin poles, wheels invisible. VAE fp32 OOM on T4, fp16 fix proven and now in script. Next: exposure prompt reroll leg 1, judge, then leg 2.",
};

// Camera direction (realism skill + Cars winners, directed Dec 28).
// ONE kind of real: UGC phone. Never 50mm cinematic words mixed with
// handheld. Old driver faults fixed: 25deg azimuth read straight-rear
// and cropped the right taillight, uniform jitter teleported between
// shake targets, perfect tracking read gimbal.
export const CAMERA_DIRECTION = {
  kind: "UGC phone handheld, one kind of real, never cinematic lens words",
  lens: "30mm phone-main feel, vertical 9:16",
  angle: "behind-left rear three-quarter, azimuth 37deg off rear axis, drift plus/minus 2.5deg, never orbit",
  height: "low at taillight level, 0.57m full scale, 0.15m diecast scale, aim 0.96m so camera pitches up and empty bottom road stays under 35 percent of frame (Dec 28 11:55 gate: was about 40)",
  framing: "whole car in frame, both taillights visible with margin, nose room left, tail room right, car 70 to 85 percent of frame width mid-leg gate-measured Dec 28 11:55 (hook and settle ends about 90, whole car never cropped), judge fails car under 70 percent width",
  distance: "6.1m full scale, 1.45m diecast, gate stills measured Dec 28 12:55 (5.3m/1.22m from 11:55 actually cropped the right taillight at hook and settle on own-eyes recheck, car about 100 percent width; 5.55m/1.30m still cropped; 6.1m/1.45m whole car both taillights with margin every gate frame, car 65-90 percent width), pull-back lags scale growth so the car swells in frame during the transition, aim initialized at the car so frame 1 diecast is not cropped",
  handheld: "random-walk shake integrated per frame with damped correction, micro tremor, roll plus/minus 1.1deg, amplitude proportional to distance so both scales shake the same on screen",
  operator: "aim and camera trail the car with lag and correction overshoot, imperfect reframing, never perfect tracking, never gimbal glide",
  beats: "leg 1 lean-in hook frames 1-16, growth swell 16-64, settle overshoot 64-80; leg 2 gentle push mid-drive then settle; leg 1 end composition equals leg 2 start for match cut and loop",
  leg2: "same azimuth height distance tracking through tunnel, pillars and light strips stream past for speed read, camera clears pillars, ease-in then steady drive, never stops at end",
  prompt: "imperfect handheld phone camera behind-left rear three-quarter at taillight height, slight random shake and micro corrections, whole car both taillights in frame, never smooth orbit, never gimbal",
};

export function tripoPrompt(car) {
  // Positive-only: negation words primed Flux into plates/silver (Dec 27
  // cycle); same risk in a mesh prompt, so describe only what must exist.
  return `${car}, single car, clean hard-surface mesh, correct proportions, ` +
    `gloss black wheels, smooth unmarked rear bumper, clean trunk lid, ` +
    `neutral studio turntable pose, watertight geometry for animation`;
}

export const BLOCKOUT_STEPS = [
  "1 Tripo: generate car mesh from the Tripo prompt (or image to 3D from the gated start frame). Export GLB. Reject meshes with wrong wheels, wing, or plate geometry. No Tripo account: procedural sedan blockout renders the same driver (angle/motion only, proven Dec 28), identity still comes from the gated start frame.",
  "2 Blender: import GLB, scale to real car length, matte grey clay material, wheels as separate objects so they can spin.",
  "3 Blender blockout camera direction: UGC phone only, 30mm, behind-left rear three-quarter azimuth 37deg drift plus/minus 2.5deg never orbit, low taillight height 0.78m full scale and 0.16m diecast, whole car both taillights 70 to 85 percent frame width, distance 6.6m full and 1.75m diecast gate-measured, random-walk handheld shake per frame with roll and operator lag corrections, never uniform jitter, never perfect tracking, never gimbal. Leg 1 lean-in hook frames 1-16, scale grows 0.22 to 1.0 frames 16-64 while pull-back lags growth so car swells in frame, sill and window frame sink, settle overshoot 64-80. Leg 2 same angle height distance tunnel tracking, pillars stream past, ease-in then steady. Leg 1 end equals leg 2 start composition, match cut and loop. Gate sheets leg1+leg2 verified Dec 28 camera pass, whole car both taillights every sampled frame.",
  "4 Render driver: 480x832, 16fps, grey clay on plain background, plus first and last frame stills. Headless without libEGL, EEVEE aborts: Cycles CPU 12 samples no denoise renders the clay driver anywhere (proven Dec 28); PNG sequence plus ffmpeg avoids truncated mp4. This driver carries motion and angle only, no look.",
  "5 Wan VACE: driver converted to depth control video (trained VACE modality, clay RGB alone is not), all-white generate mask, gated start frame as identity reference, prompt carries wet night look. Kaggle notebook kaggle/kaggle_vace_c63.ipynb, fail-closed ref gate Dec 28 13:55, depth-first single-leg proof Dec 28 14:55.",
  "6 Judge identity vs blockout: angle, wheel position, color, no wing, no plate. Fail rerolls, never ships drift.",
  "Fallback when no driver render or VACE quota out: gated start frame into Wan image to video, same judge. Weaker control, labeled honestly in UI.",
];


// Driver pair status (Dec 28 09:55 cycle): closer framing 6.6m/1.75m
// gate-measured 70-85 percent width, rear surfacing taper/bumper/wrap
// taillights, window frame scale cue. Prior 08:55: lofted sedan pass. Stacked
// boxes read pickup/spoiler through three tweaks (inset cabin + flat
// deck = bed, raised crown = wing, both own-eyes gate fails). Fix:
// two lofts, lower body shoulder/haunch + cabin continuous windshield
// roof fastback landing on trunk, dark glass vs clay, no roof slab,
// no deck slope, wet dark street with taillight reflection filling
// foreground. Gate stills leg1+leg2 own-eyes: sedan fastback reads,
// both taillights whole. Honest flaws: rear still flat/boxy, sill
// scale cue invisible at low camera (ref frame carries it), hook
// frame car small. Photoreal leg still blocked: VACE anonymous
// ZeroGPU quota error null again this cycle, HF token paste unlock.
export const DRIVER_PAIR = {
  leg1: "diecast sill scale-grow 0.22 to 1.0, street environment rises in frames 12-36 (earlier rise Dec 28 12:55: frames 20-54 left frame 40 sky empty, environment still a third sunk), 80 frames, 5s, 480x832 16fps",
  leg2: "wet tunnel drive-away, pillars and light strips stream past, 80 frames, 5s, same azimuth height distance",
  stitch: "leg-1 last frame is leg-2 first frame reference, concat legs, no still padding, loop leg-2 end back to leg-1 hook framing",
  fill: "NO streetlamp poles at all (heads read as floating dashes 11:55, headless poles read as chimneys 12:55, both removed) plus closer taller dark buildings (inner face 8.3m, 3.6-6.0m tall, facade darker than sky so windows attach, far-side windows only capped below roofline, near-side windows face away) fill top third, NO lane dashes or wet streaks at all (read as foreground planks both legs, removed; tunnel strips and passing poles/buildings sell speed), black body 0.055 albedo not pale grey slab, car never floats in empty grey",
  cabin: "lofted sedan, continuous windshield roof fastback profile landing on trunk, dark glasshouse near body width, roof panel follows roofline, never stacked boxes, slab cab, pickup bed, or roof reading as spoiler",
  rear: "tapered rear narrower and lower than haunch, curved bumper loft under trunk lip, thin wrap taillights around rear corners onto haunch, deep red emission 0.55 gate-measured Dec 28 10:55 (1.6 blew salmon under AgX), dark diffuser and exhausts, never flat slab rear, B-pillar and door crease break the glass blob and blank flank, wider tires with rim discs",
  sillCue: "window frame uprights plus city bokeh backdrop behind diecast carry the scale cue in the hook, frame and backdrop sink fully under street frames 16-30 before camera reaches them (slow sink put a backdrop slab across frame 40, gate fail)",
  contact: "tunnel pillars land on plinths against wall panels under a ceiling slab, no cut-off window frame in the hook frame, nothing floats in empty grey",
  judge: "fail takes with car under 70 percent frame width, empty bottom composition over 35 percent plain road, empty top third, cropped taillight or nose, pale grey slab rear instead of black body, flat slab rear, salmon or pink rectangle taillights, floating lamp heads or strips, chimney poles, floating window squares above rooflines, plank-like foreground dashes, thin sliver wheels, glass-blob cabin, environment visible at diecast scale, slab cabin, pickup bed, roof as spoiler, floating roof, or floating pillars (Dec 28 12:55 gate)",
};

// Identity judge spec: finished frames compared against blockout + gate.
export function blockoutJudgeSpec(car) {
  return `same exact ${car} as reference, rear three-quarter angle held like blockout, ` +
    `black wheels in correct positions and turning, same color, no wing or spoiler, ` +
    `no license plate, no text, wet night environment, imperfect handheld phone camera behind-left rear three-quarter at taillight height, whole car both taillights, slight random shake, never smooth orbit`;
}

export function blockoutSpec(car, format = "model-to-real") {
  return {
    pipeline: "tripo-blender-wan",
    car, format,
    tripo_prompt: tripoPrompt(car),
    blender: {
      import: "GLB from Tripo, real-world scale, clay grey material, wheels separate",
      camera: CAMERA_DIRECTION,
      motion: format === "model-to-real"
        ? "diecast scale on windowsill plane, rolls forward, scale grows to real car, same angle through transition, then wet street drive"
        : "car drives forward, wheels rotate at ground speed, background planes stream past",
      render: "480x832 portrait, 16fps, driver.mp4 plus first.png last.png, plain background",
    },
    driver_pair: DRIVER_PAIR,
    wan: {
      route: VACE_ROUTE.name, host: VACE_ROUTE.host, endpoint: VACE_ROUTE.ep,
      inputs: "prompt + gated start frame + end frame + blockout driver video",
      fallback: "gated start frame into Wan image to video when driver or quota missing",
      backup: BACKUP_ROUTE.note,
    },
    judge: blockoutJudgeSpec(car),
    steps: BLOCKOUT_STEPS,
  };
}

// Blender Python: builds the blockout scene around an imported car GLB.
// Run inside Blender scripting workspace, set CAR_GLB path first.
export function blenderScript(car) {
  return `# Vima blockout driver render: ${car}
# 1. Set CAR_GLB to your Tripo export. 2. Run in Blender Scripting.
# 3. Render Animation -> driver.mp4 (480x832, 16fps) for Wan VACE.
import bpy, math
CAR_GLB = "/path/to/tripo-car.glb"
FPS, FRAMES = 16, 80  # 5s leg
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start, scene.frame_end = 1, FRAMES
scene.render.resolution_x, scene.render.resolution_y = 480, 832
# EEVEE_NEXT only exists in Blender 4.2+; 4.0/4.1 call it BLENDER_EEVEE
# and raise on the new name (verified Dec 28 cycle, Blender 4.0.2).
try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
except Exception:
    scene.render.engine = "BLENDER_EEVEE"
# Headless VM without libEGL: EEVEE aborts at render. Fallback that
# rendered the proven Dec 28 driver: Cycles CPU, 12 samples, no denoise.
# scene.render.engine = "CYCLES"; scene.cycles.samples = 12
# scene.cycles.use_denoising = False; scene.cycles.device = "CPU"
scene.render.filepath = "//driver.mp4"
scene.render.image_settings.file_format = "FFMPEG"
scene.render.ffmpeg.format = "MPEG4"
# Clay material: geometry and motion only, look comes from Wan + gate frame
clay = bpy.data.materials.new("clay"); clay.use_nodes = True
clay.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (0.45,0.45,0.47,1)
bpy.ops.import_scene.gltf(filepath=CAR_GLB)
car = [o for o in bpy.context.selected_objects if o.type == "MESH"]
for o in car:
    o.data.materials.clear(); o.data.materials.append(clay)
# Normalize: Tripo exports arrive at arbitrary scale/offset. Scale longest
# horizontal axis to 4.7m, center on origin, wheels resting on z=0.
from mathutils import Vector
pts = [o.matrix_world @ Vector(c) for o in car for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
s = 4.7 / max(hi.x - lo.x, hi.y - lo.y)
root = bpy.data.objects.new("car_root", None); scene.collection.objects.link(root)
for o in car:
    o.parent = root
    o.matrix_parent_inverse = root.matrix_world.inverted()
root.scale = (s, s, s)
root.location = (-(lo.x + hi.x) / 2 * s, -(lo.y + hi.y) / 2 * s, -lo.z * s)
bpy.context.view_layer.update()
# Ground plane (plain for depth; look comes from Wan + gate frame)
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 7, 0))
ground = bpy.context.object; ground.data.materials.append(clay)
# Car path: rolls forward 14m, rear three-quarter held by tracking camera.
# Assumes car forward is +Y after import; rotate root z if Tripo faced +X.
base = root.location.copy()
root.keyframe_insert("location", frame=1)
root.location = base + Vector((0, 14, 0)); root.keyframe_insert("location", frame=FRAMES)
root.location = base
# Wheels: spin matched to ground speed (name wheel objects wheel_* in Tripo
# cleanup; radius from each wheel bbox height, spin about local X)
for o in car:
    if "wheel" in o.name.lower():
        r = max(o.dimensions.z, 0.2) / 2
        o.rotation_euler.x = 0; o.keyframe_insert("rotation_euler", frame=1)
        o.rotation_euler.x = -14 / r; o.keyframe_insert("rotation_euler", frame=FRAMES)
        o.rotation_euler.x = 0
# Camera direction Dec 28: UGC phone, 30mm, behind-left azimuth 37deg,
# taillight height, random-walk shake + roll + operator lag, no orbit.
# Full directed driver: vima-cycles blockout_camera.py (leg1+leg2).
from mathutils import Quaternion
cam_data = bpy.data.cameras.new("cam"); cam_data.lens = 30
cam = bpy.data.objects.new("cam", cam_data); scene.collection.objects.link(cam)
scene.camera = cam
import random; random.seed(7)
walk=[0.0]*3; vel=[0.0]*3; azw=0.0; azv=0.0; roll=0.0; rollv=0.0
aim_y=0.0; cam_y=0.0
for f in range(1, FRAMES + 1):
    t = (f - 1) / (FRAMES - 1)
    drive = 14 * t
    dist = 8.4 - 0.5 * math.sin(math.pi * t)
    for i in range(3):
        vel[i] += random.gauss(0,0.0016) - walk[i]*0.045 - vel[i]*0.18
        walk[i] += vel[i]
    azv += random.gauss(0,0.05) - azw*0.03 - azv*0.15; azw += azv
    rollv += random.gauss(0,0.05) - roll*0.04 - rollv*0.16; roll += rollv
    az = math.radians(37.0 + max(-2.5, min(2.5, azw)))
    amp = dist * 0.0075
    aim_y += (drive - aim_y) * 0.16
    cam_y += (drive - cam_y) * 0.11
    aim = Vector((-0.25 + walk[0]*amp*2.2, aim_y - 0.55, 0.62 + walk[2]*amp*1.6))
    loc = Vector((-dist*math.sin(az) + walk[0]*amp,
                  cam_y - dist*math.cos(az) + walk[1]*amp,
                  0.78 + walk[2]*amp))
    cam.location = loc
    q = (aim - loc).to_track_quat("-Z", "Y")
    qr = Quaternion((0,0,1), math.radians(max(-1.1, min(1.1, roll))))
    cam.rotation_euler = (q @ qr).to_euler()
    cam.keyframe_insert("location", frame=f)
    cam.keyframe_insert("rotation_euler", frame=f)
# Sun BEFORE stills: it used to be added after, so first/last reference
# stills rendered near-black while the driver video was lit (Dec 28).
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 3
so = bpy.data.objects.new("sun", sun); scene.collection.objects.link(so)
so.rotation_euler = (math.radians(50), 0, math.radians(30))
world = bpy.data.worlds.new("w"); scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.08, 0.09, 0.12, 1)
# First/last stills for Wan start/end reference, then restore video output
for f, name in ((1, "//first.png"), (FRAMES, "//last.png")):
    scene.frame_set(f)
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = name
    bpy.ops.render.render(write_still=True)
scene.render.image_settings.file_format = "FFMPEG"
scene.render.filepath = "//driver.mp4"
scene.frame_set(1)
print("Vima blockout ready: render animation for driver.mp4, save frame 1 and last as stills")
`;
}
