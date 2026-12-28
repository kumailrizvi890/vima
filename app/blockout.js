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
  host: "rurrence-wan-vvce.hf.space",
  ep: "generate",
  // data: [prompt, start, end, driver, fps, steps, guidance, seed, size]
  size: "480*832",
  free: true,
  proven: false,
  note: "Free ZeroGPU space, 1.3B, portrait 480x832, driver max 8s. Quota shared with other Wan spaces. Needs a Blender blockout driver render; without one Vima uses gated start frame reference instead.",
};

export function tripoPrompt(car) {
  return `${car}, single car only, clean hard-surface mesh, correct proportions, ` +
    `gloss black wheels, smooth rear bumper, no license plate, no text, no wing, ` +
    `neutral studio turntable pose, watertight geometry for animation`;
}

export const BLOCKOUT_STEPS = [
  "1 Tripo: generate car mesh from the Tripo prompt (or image to 3D from the gated start frame). Export GLB. Reject meshes with wrong wheels, wing, or plate geometry.",
  "2 Blender: import GLB, scale to real car length, matte grey clay material, wheels as separate objects so they can spin.",
  "3 Blender blockout: animate exact shot, rear three-quarter held, car path, wheel rotation matched to ground speed, handheld camera shake keyframed, never smooth orbit.",
  "4 Render driver: 480x832, 16fps, grey clay on plain background, plus first and last frame stills. This driver carries motion and angle only, no look.",
  "5 Wan VACE: driver video plus gated start frame as identity reference, prompt carries wet night look. Depth preprocess inside VACE locks motion to blockout.",
  "6 Judge identity vs blockout: angle, wheel position, color, no wing, no plate. Fail rerolls, never ships drift.",
  "Fallback when no driver render or VACE quota out: gated start frame into Wan image to video, same judge. Weaker control, labeled honestly in UI.",
];

// Identity judge spec: finished frames compared against blockout + gate.
export function blockoutJudgeSpec(car) {
  return `same exact ${car} as reference, rear three-quarter angle held like blockout, ` +
    `black wheels in correct positions and turning, same color, no wing or spoiler, ` +
    `no license plate, no text, wet night environment, imperfect handheld camera`;
}

export function blockoutSpec(car, format = "model-to-real") {
  return {
    pipeline: "tripo-blender-wan",
    car, format,
    tripo_prompt: tripoPrompt(car),
    blender: {
      import: "GLB from Tripo, real-world scale, clay grey material, wheels separate",
      camera: "rear three-quarter held, handheld shake keyframes, 35mm phone lens feel",
      motion: format === "model-to-real"
        ? "diecast scale on windowsill plane, rolls forward, scale grows to real car, same angle through transition, then wet street drive"
        : "car drives forward, wheels rotate at ground speed, background planes stream past",
      render: "480x832 portrait, 16fps, driver.mp4 plus first.png last.png, plain background",
    },
    wan: {
      route: VACE_ROUTE.name, host: VACE_ROUTE.host, endpoint: VACE_ROUTE.ep,
      inputs: "prompt + gated start frame + end frame + blockout driver video",
      fallback: "gated start frame into Wan image to video when driver or quota missing",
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
scene.render.engine = "BLENDER_EEVEE_NEXT"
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
root = bpy.data.objects.new("car_root", None); scene.collection.objects.link(root)
for o in car: o.parent = root
# Ground plane streams under car (wet street placeholder, plain for depth)
bpy.ops.mesh.primitive_plane_add(size=60, location=(0,0,0))
ground = bpy.context.object; ground.data.materials.append(clay)
# Car path: rolls forward, rear three-quarter held by camera parenting
root.location = (0, 0, 0.35); root.keyframe_insert("location", frame=1)
root.location = (0, 14, 0.35); root.keyframe_insert("location", frame=FRAMES)
# Wheels: spin matched to ground speed (name wheel objects wheel_* in Tripo cleanup)
for o in car:
    if "wheel" in o.name.lower():
        o.rotation_euler.x = 0; o.keyframe_insert("rotation_euler", frame=1)
        o.rotation_euler.x = -14 / 0.35; o.keyframe_insert("rotation_euler", frame=FRAMES)
# Camera: rear three-quarter, handheld shake keyframes, never smooth orbit
cam_data = bpy.data.cameras.new("cam"); cam_data.lens = 35
cam = bpy.data.objects.new("cam", cam_data); scene.collection.objects.link(cam)
scene.camera = cam
import random; random.seed(42)
for f in range(1, FRAMES + 1, 4):
    t = (f - 1) / (FRAMES - 1)
    cam.location = (3.4 + random.uniform(-0.06,0.06), 14*t - 5.2 + random.uniform(-0.06,0.06), 1.5 + random.uniform(-0.04,0.04))
    cam.rotation_euler = (math.radians(84), 0, math.radians(33))
    cam.keyframe_insert("location", frame=f); cam.keyframe_insert("rotation_euler", frame=f)
# Sun for readable depth shading
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 3
so = bpy.data.objects.new("sun", sun); scene.collection.objects.link(so)
so.rotation_euler = (math.radians(50), 0, math.radians(30))
print("Vima blockout ready: render animation for driver.mp4, save frame 1 and last as stills")
`;
}
