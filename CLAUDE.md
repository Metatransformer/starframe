# Starframe

## Design System

Always read [DESIGN.md](DESIGN.md) before making any visual or UI decision.
All font choices, colors, spacing, radius, motion and the illustration language are defined there.
Do not deviate without explicit user approval. In QA mode, flag any code that doesn't match DESIGN.md.

The three rules most easily broken by accident:

1. **The studio surround is truly achromatic (R=G=B).** A tint shifts the perceived hue of every thumbnail and render on screen. Art always sits on `--art-mat` `#1A1A1A` with a 24px gutter, in both registers.
2. **Gold `#E8B54A` is the accent and is never a status colour.** Statuses are pass `#4ADE80`, fail `#F0564A`, working `#4CB8E8`, blocked `#A78BFA`. On the light register gold is a marker only (1.7:1) — use `#8A6218` for text.
3. **Departure Mono renders at 11px or 22px only**, uppercase, smoothing off, Overworld register only. Off those bitmap multiples it turns to mush.
