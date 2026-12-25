"""Distilled shot router for MotionField, using Kumail's distillation project
(~/workspace/ai-skills-projects/05-model-distillation) unchanged:
TF-IDF uni+bigram teacher -> 96-bucket hashed student, soft labels, T=2, alpha=0.3
(his validation-selected hyperparameters).

Task: prompt -> best camera preset (8 classes). The student ships in the web
app (no vocabulary table, ~800 params) and runs instantly on the phone.
"""
import json, random, re, sys
sys.path.insert(0, "/home/hatch/workspace/ai-skills-projects/05-model-distillation")
from data import Example
from features import TeacherFeaturizer, StudentFeaturizer
from model import LogisticRegression, softmax

CLASSES = ["dolly-in", "orbit", "fpv", "aerial", "arc", "crash-zoom", "handheld", "static"]
# scene fragments + motion language per class (teacher learns phrases; student gets unigrams)
SCENES = ["neon tokyo street in the rain", "seattle skyline at dusk", "tropical beach at sunset",
          "snowy mountain village", "desert dunes golden hour", "forest waterfall morning",
          "astronaut on a planet", "sports car on a highway", "coffee shop window",
          "skateboarder in a park", "surfer on a wave", "city rooftop party",
          "old town alley", "lake cabin sunrise", "concert stage lights", "market street crowd"]
MOTION = {
    "dolly-in": ["slow push in toward the subject", "camera moves closer revealing detail",
                "gentle push into the scene", "close in on the face slowly", "dolly forward into the moment"],
    "orbit": ["camera circles around the subject", "360 orbit around the hero", "rotate around showing every side",
              "spin around the product", "circling shot of the statue"],
    "fpv": ["fpv drone dive through the street", "fast plunge down the cliff", "drone swoops through the tunnel",
            "racing dive over the rooftops", "first person flight through trees"],
    "aerial": ["aerial pullback revealing the whole city", "drone rises up and away", "high above looking down at the valley",
               "crane up over the skyline", "bird view of the coastline"],
    "arc": ["camera sweeps sideways across the scene", "arc shot moving around the front", "pan across the landscape",
            "side tracking shot following the runner", "glide laterally past the buildings"],
    "crash-zoom": ["crash zoom snap into the eyes", "sudden fast zoom punch in", "whip zoom to the sign",
                   "rapid zoom on the reaction", "snap zoom dramatic reveal"],
    "handheld": ["handheld raw shaky documentary feel", "walking through the crowd handheld", "raw vlog style movement",
                 "unstable handheld chase", "gritty handheld close up"],
    "static": ["locked off still shot breathing", "static tripod wide shot", "fixed camera timelapse clouds",
               "still frame people pass by", "motionless contemplative shot"],
}
rng = random.Random(42)
def make(n_per_class, labeled=True):
    out = []
    for ci, cls in enumerate(CLASSES):
        for _ in range(n_per_class):
            text = f"{rng.choice(SCENES)} {rng.choice(MOTION[cls])}"
            if rng.random() < 0.3: text = f"{rng.choice(MOTION[cls])} {rng.choice(SCENES)}"
            tokens = tuple(re.findall(r"[a-z0-9]+", text.lower()))
            out.append(Example(tokens, ci if labeled else -1))
    rng.shuffle(out)
    return out

train = make(220)          # labeled: teacher training
transfer = make(400, labeled=False)  # unlabeled: soft labels only
test = make(120)           # held out

tf = TeacherFeaturizer(min_df=3).fit(train)
teacher = LogisticRegression(tf.n_features, len(CLASSES))
teacher.fit([tf.transform_one(e.tokens) for e in train], [e.label for e in train],
            alpha=1.0, epochs=30)
def acc(model, feat, data):
    return sum(model.predict(feat.transform_one(e.tokens)) == e.label for e in data) / len(data)
t_acc = acc(teacher, tf, test)

sf = StudentFeaturizer(n_buckets=96)
# small labeled budget for student + big unlabeled transfer set (his setup)
student_labeled = make(25)
X = [sf.transform_one(e.tokens) for e in student_labeled + transfer]
labels = [e.label for e in student_labeled] + [-1] * len(transfer)
soft = [softmax(teacher.logits(tf.transform_one(e.tokens)), 2.0) for e in student_labeled + transfer]
student = LogisticRegression(96, len(CLASSES))
student.fit(X, labels, soft_targets=soft, alpha=0.3, temperature=2.0, epochs=40)

hard = LogisticRegression(96, len(CLASSES))
hard.fit([sf.transform_one(e.tokens) for e in student_labeled],
         [e.label for e in student_labeled], alpha=1.0, epochs=40)

s_acc, h_acc = acc(student, sf, test), acc(hard, sf, test)
fidelity = sum(student.predict(sf.transform_one(e.tokens)) ==
               teacher.predict(tf.transform_one(e.tokens)) for e in test) / len(test)
print(f"teacher {t_acc:.3f} ({teacher.n_params} params) | student distilled {s_acc:.3f} "
      f"| hard-label {h_acc:.3f} | fidelity {fidelity:.3f} | student {student.n_params} params")

weights = [[round(w, 4) for w in row] for row in student.weights]
bias = [round(b, 4) for b in student.bias]
js = ("// Distilled shot router: TF-IDF teacher -> 96-bucket hashed student\n"
      f"// (Kumail's distillation project, T=2 alpha=0.3). Teacher {t_acc:.3f} acc, "
      f"student {s_acc:.3f}, fidelity {fidelity:.3f}, {student.n_params} params.\n"
      f"export const ROUTER_CLASSES = {json.dumps(CLASSES)};\n"
      f"export const ROUTER_BIAS = {json.dumps(bias)};\n"
      f"export const ROUTER_WEIGHTS = {json.dumps(weights)};\n")
open("/home/hatch/workspace/motionfield/app/router-weights.js", "w").write(js)
print("wrote app/router-weights.js", len(js), "bytes")
for probe in ["neon tokyo street rain slow push in", "drone dive through the city fast",
              "camera circles around the car", "still tripod shot of the lake",
              "handheld walking through market crowd", "aerial view pullback over seattle"]:
    toks = tuple(re.findall(r"[a-z0-9]+", probe))
    p = softmax(student.logits(sf.transform_one(toks)))
    best = max(range(len(CLASSES)), key=lambda c: p[c])
    print(f"  {probe!r} -> {CLASSES[best]} ({p[best]:.2f})")
