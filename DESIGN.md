# MOONDAY Experience and Interface Design

**Status:** Living design contract

## Experience statement

MOONDAY should feel like opening a quiet, capable space at the edge of a busy day. The user meets a small moon that is present without demanding attention, emotionally aware without becoming theatrical, and useful without resembling a corporate dashboard.

The design test is simple: does the screen help the user speak, reflect, and continue—or does it make them manage software?

## Design principles

1. **Conversation first.** The current thought and MOONDAY's response dominate the hierarchy.
2. **Warm restraint.** Use softness, light, and motion deliberately; avoid decorative noise and glass effects on every surface.
3. **Visible state.** Listening, thinking, speaking, saving, errors, and navigation progress must be perceivable.
4. **Tentative emotion.** UI copy says “might,” “sounds like,” and “could be,” never labels the user as a diagnosis.
5. **User control.** Memory, voice, shared media, proactive prompts, and generated insights expose clear controls and consequences.
6. **Quiet continuity.** Surface relevant history and memory without turning the product into an analytics dashboard.

## Visual language

### Palette

The implemented tokens in `src/routes/layout.css` are the source of truth:

| Role                | Token                     | Value                 |
| ------------------- | ------------------------- | --------------------- |
| Background          | `deep-navy`               | `#061716`             |
| Surface             | `soft-dark-blue`          | `#0c2523`             |
| Primary glow/action | `cyan-glow`               | `#31bfa9`             |
| Warm lunar accent   | `moon-yellow`             | `#b89b54`             |
| Secondary accent    | `violet-glow`             | `#8170d8`             |
| Primary text        | `soft-white`              | `#edf5f2`             |
| Secondary text      | `pale-silver`             | `#c2d6d1`             |
| Muted text          | `slate-gray`              | `#829b96`             |
| Error / success     | `soft-red` / `calm-green` | `#ff918b` / `#78ddb2` |

Use the dark green-navy foundation across all screens. Cyan communicates active state and primary actions; violet is secondary; moon yellow is a sparing emotional accent. Red is reserved for errors and destructive actions.

### Typography

- **Display and headings:** Sora Variable; concise, confident, slightly futuristic.
- **Body and controls:** Nunito Sans Variable; warm and highly readable.
- Default body size is 16px with comfortable line height.
- Eyebrows are small uppercase labels with increased tracking; they provide orientation, not decoration.

### Surfaces and depth

- Prefer solid or gently graded dark surfaces with subtle borders.
- Use blur only where navigation or overlays need separation.
- Keep shadows broad and low-contrast.
- Cards group meaningful units: a memory, reflection, check-in, or discrete setting.

## Layout behavior

### Desktop

- A persistent left rail holds brand, moon state, primary navigation, and the privacy message.
- Chat may use a wider canvas than content pages.
- Secondary context belongs in a panel or drawer and must not squeeze the conversation below a readable width.

### Mobile

- Use a compact top bar for identity and moon state.
- Primary navigation becomes a safe-area-aware bottom bar.
- The composer stays reachable above the bottom navigation and keyboard.
- Drawers and dialogs use the full available width with generous touch targets.

### Page intentions

- **Home:** orient the user, offer a daily check-in, and make starting or continuing effortless.
- **Chat / Reflections:** prioritize messages and composer; show thinking, speech, memory use, and steering without crowding the transcript.
- **Journal:** present daily/weekly reflection and mood trends as narrative aids, not clinical charts.
- **Memories:** make search, type, importance, sensitivity, edit, and deletion understandable.
- **Settings:** group personality, provider, voice, memory, privacy, and destructive controls progressively.

## Moon avatar

The moon is a status instrument and emotional anchor, not a mascot that competes with content. Supported states include `idle`, `listening`, `thinking`, `speaking`, `happy`, `concerned`, and `sleepy`.

- Idle motion is slow and subtle.
- Listening and speaking are more legible but never frantic.
- Concern is gentle; avoid alarmist facial or color treatment.
- State must also be available in text or accessible labels.
- Respect `prefers-reduced-motion` and preserve meaning when animation is removed.

## Interaction patterns

- Primary actions are clear, singular, and cyan-accented.
- Destructive memory/data actions require confirmation and state exactly what will be removed.
- Touch controls provide immediate pressed feedback.
- Long-running navigation or generation shows progress quickly.
- Streaming text should remain readable and should not cause layout jumps.
- Voice always has start, stop/cancel, transcript review, and output interruption controls.
- Shared URLs and images require explicit intent and communicate retention behavior before submission.

## Content design

MOONDAY copy is concise, specific, and gently human.

- Reflect: “It sounds like this might be closer to overwhelm than laziness.”
- Act: offer one small next step when useful.
- Ask: prefer one useful question over a questionnaire.
- Avoid repetitive validation, corporate filler, fake intimacy, and excessive disclaimers.
- Match the user's language and selected style without changing safety boundaries.
- Sarcasm may target the situation, never vulnerability, identity, appearance, or distress.

## Accessibility baseline

- All functionality is keyboard-operable.
- Focus indicators remain visible and high contrast.
- Icons used as controls have accessible names.
- Status changes use appropriate live regions without becoming noisy.
- Text and interactive controls meet WCAG AA contrast targets.
- Touch targets should be approximately 44×44 CSS pixels where practical.
- Color is never the only carrier of mood, error, provider, or memory state.
- Reduced motion disables non-essential animation and transitions.

## Design review checklist

- Does the primary conversation/reflection task remain visually dominant?
- Is every AI, voice, upload, memory, and navigation state visible?
- Can the user understand what will be stored or deleted?
- Does the copy avoid diagnosis, certainty, and manufactured intimacy?
- Does the design work at mobile and desktop widths, with keyboard and reduced motion?
- Does the screen use existing tokens and components before introducing a new visual primitive?
