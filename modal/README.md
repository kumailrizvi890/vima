# Your own free backend on Modal ($30/month free compute)

Modal Starter gives $30/month of free compute (card on file, billed per second,
scale-to-zero). At L4/T4 rates that is roughly 40-55 GPU-hours a month —
hundreds of Wan clips — resetting monthly. This is the closest thing to
"unlimited free" that actually exists, and it runs YOUR engine, not a shared demo.

Setup (one time, ~10 min):
1. modal.com -> sign up, add card (required even for free credit).
2. `pip install modal && modal token new`
3. `modal deploy modal/wan_backend.py`
4. Paste the deployed URL into MotionField stones -> Modal backend.

The backend serves Wan2.2 TI2V-5B image-to-video over HTTPS with a shared
secret header. Keep the secret private; anyone with the URL+secret spends
your credit.
