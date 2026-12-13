---
name: Parchi
description: A doctor-supervised prescription line, drawn as a transit map on midnight enamel.
colors:
  enamel: "#0f1f3d"
  enamel-deep: "#0a1630"
  enamel-raised: "#172b52"
  porcelain: "#f4f1ea"
  porcelain-deep: "#e8e2d4"
  slate-ink: "#45506a"
  mist: "#a9b6cf"
  parchi: "#1fa463"
  parchi-deep: "#13774a"
  parchi-bright: "#2bc277"
  today: "#e23b2e"
  signal: "#b8261b"
  led: "#f2a900"
  led-panel: "#070707"
  cobalt: "#2a62d8"
  cobalt-light: "#8fb1ff"
  slip-paper: "#fffdf6"
  slip-ink: "#26357d"
typography:
  display:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.4rem, 5.6vw, 4.6rem)"
    fontWeight: 700
    lineHeight: 0.98
    letterSpacing: "-0.02em"
    fontVariation: "'wdth' 88"
  headline:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.1rem, 4.4vw, 3.75rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.015em"
    fontVariation: "'wdth' 88"
  title:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.6rem, 2.6vw, 2.2rem)"
    fontWeight: 700
    lineHeight: 1.05
    fontVariation: "'wdth' 90"
  station:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.25
    fontVariation: "'wdth' 92"
  sign-hindi:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.25
  body:
    fontFamily: "Mukta, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    letterSpacing: "0.12em"
    fontVariation: "'wdth' 88"
  tag:
    fontFamily: "Anek Devanagari, Nirmala UI, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.05em"
    fontVariation: "'wdth' 90"
  led:
    fontFamily: "Doto, ui-monospace, monospace"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "0.14em"
    fontFeature: "'tnum'"
rounded:
  tag: "4px"
  notice: "6px"
  field: "8px"
  inset: "10px"
  plate: "14px"
  plate-lg: "18px"
  pill: "9999px"
spacing:
  track: "8px"
  gutter: "20px"
  gutter-sm: "32px"
  stop-gap: "56px"
  heading-gap: "64px"
  section: "96px"
  section-lg: "128px"
components:
  button-primary:
    backgroundColor: "{colors.parchi}"
    textColor: "{colors.enamel-deep}"
    typography: "{typography.station}"
    rounded: "{rounded.pill}"
    padding: "14px 24px"
  button-primary-hover:
    backgroundColor: "{colors.parchi-bright}"
    textColor: "{colors.enamel-deep}"
  button-ghost:
    textColor: "{colors.porcelain}"
    rounded: "{rounded.pill}"
    padding: "16px 28px"
  route-switch-on:
    backgroundColor: "{colors.porcelain}"
    textColor: "{colors.enamel}"
    rounded: "{rounded.pill}"
    padding: "10px 16px"
  route-switch-off:
    textColor: "{colors.mist}"
    rounded: "{rounded.pill}"
    padding: "10px 16px"
  plate:
    backgroundColor: "{colors.porcelain}"
    textColor: "{colors.enamel}"
    rounded: "{rounded.plate}"
    padding: "24px"
  plate-raised:
    backgroundColor: "{colors.enamel-raised}"
    textColor: "{colors.porcelain}"
    rounded: "{rounded.plate}"
    padding: "24px"
  tag-plain:
    backgroundColor: "{colors.porcelain-deep}"
    textColor: "{colors.enamel}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "4px 8px"
  tag-signal:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.porcelain}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "4px 8px"
  tag-parchi:
    backgroundColor: "{colors.parchi}"
    textColor: "{colors.enamel-deep}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "4px 8px"
  tag-led:
    backgroundColor: "{colors.led}"
    textColor: "{colors.enamel-deep}"
    typography: "{typography.tag}"
    rounded: "{rounded.tag}"
    padding: "4px 8px"
  service-notice:
    backgroundColor: "{colors.signal}"
    textColor: "{colors.porcelain}"
    rounded: "{rounded.notice}"
    padding: "8px 10px"
  field:
    backgroundColor: "#ffffff"
    textColor: "{colors.enamel}"
    rounded: "{rounded.field}"
    padding: "10px 12px"
  led-board:
    backgroundColor: "{colors.led-panel}"
    textColor: "{colors.led}"
    typography: "{typography.led}"
    rounded: "{rounded.inset}"
    padding: "10px 24px"
  slip-chip:
    backgroundColor: "{colors.slip-paper}"
    textColor: "{colors.slip-ink}"
    rounded: "{rounded.tag}"
    width: "168px"
    height: "54px"
  station-stop:
    backgroundColor: "{colors.porcelain}"
    rounded: "{rounded.pill}"
    size: "26px"
  interchange:
    backgroundColor: "{colors.porcelain}"
    rounded: "{rounded.pill}"
    size: "36px"
---

# Design System: Parchi

## Overview

**Creative North Star: "The Midnight Line Map"**

Parchi is drawn as a transit diagram. Care is a rail line that runs from the doctor's voice to the patient's ear. The ground is midnight-blue enamel. Porcelain plates sit on it like station boards, and thick coloured lines run across it, bending only at right angles and 45° diagonals. The world borrows two things from the government OPD hall: the amber dot-matrix token board, and bilingual station signage with Devanagari set above English. The result is civic, legible and calm. It reads as public wayfinding, not as an AI startup.

The system's main idea is that **state is carried by the form of the line**. A dashed line means unverified or disrupted. A solid line means approved by the doctor. The ringed interchange circle is the doctor's approval gate, which every prescription has to pass. Struck-through text means superseded. Colour supports this grammar but never carries it alone, so the meaning survives greyscale and colour-blind viewing. That makes the product's main safety promise visible: nothing reaches the patient until it has crossed the interchange.

Density is generous and slow. Sections alternate between enamel and porcelain grounds, giving the page the rhythm of a line passing through stations. Each section heading carries a short stub of its own line instead of a label above it. Motion is part of the map: lines draw themselves stop by stop, service notices flip in like departure-board updates, and the LED digits roll. Under reduced motion, everything settles into its final state.

**Scope.** This world currently ships only on the landing route (`/`). The doctor app screens (`app/(app)/*` and the non-landing components) still use the earlier ivory, teal and emerald styling with a serif display fallback. Those screens are **pending migration** to this system. The older tokens are not part of it, and new work should not extend them.

**Key Characteristics:**
- Midnight enamel ground with porcelain plates; no soft shadows.
- Line inks: Parchi green, Today scarlet, LED amber and cobalt for the delivery branches.
- Line form carries state: dashed means unverified or disrupted, solid means approved, the ringed circle is the doctor's approval, and struck-through means superseded.
- Lines are 8px thick and bend only at 45° or 90°.
- Bilingual station signs, with Devanagari above English, in one width-axis sign face.
- An amber dot-matrix LED board for queue and token information.

## Colors

The palette is a night-time line map: a deep blue enamel ground, warm porcelain plates and a small set of saturated line inks, each with one job.

### Primary
- **Parchi Line Green** (`parchi`): the Parchi line itself, the primary action fill, the interchange ring, the approved state and the second clause of key headlines. On porcelain grounds, text and small icons use **Deep Parchi Green** (`parchi-deep`) for contrast. **Bright Parchi Green** (`parchi-bright`) is reserved for primary-button hover.

### Secondary
- **Today Scarlet** (`today`): the disrupted Today line (always dashed), its station rings and the dashed "650? / 500?" uncertainty boxes. **Signal Red** (`signal`) is the solid plate version: service notices, "Line suspended" plates, the suspended terminus marker and signal tags. Use it wherever porcelain text has to sit on red.

### Tertiary
- **LED Amber** (`led`): the token board's lit dots, the focus ring, text selection, the unverified-draft band and "verify" tags, and the dashed rings of unverified steps in the safety flow. It means attention and pending, never approval. **LED Panel Black** (`led-panel`) is used only as the token board's unlit matrix.
- **Delivery Cobalt** (`cobalt`): the branches that carry the approved prescription to channels (WhatsApp, audio, basic phone) and the Delivery and Technology section stubs. On enamel, cobalt text and icons use **Cobalt Light** (`cobalt-light`) for legibility.

### Neutral
- **Midnight Enamel** (`enamel`): the map ground for the hero and every dark section, and the text colour on porcelain plates.
- **Deep Enamel** (`enamel-deep`): the navigation bar, footer and text on green or amber fills.
- **Raised Enamel** (`enamel-raised`): dark plates laid on enamel, such as voice, audio and follow-up cards, and the A5 sheet header.
- **Porcelain** (`porcelain`): light section grounds, plates and station centres, and the main text on enamel.
- **Porcelain Deep** (`porcelain-deep`): inset panels, plain tags, field borders and dividers on porcelain.
- **Slate Ink** (`slate-ink`): secondary text on porcelain, and the Devanagari line of a station name on light grounds.
- **Mist** (`mist`): secondary text on enamel, Devanagari station lines on dark grounds and inactive navigation.
- **Slip Paper** (`slip-paper`) and **Ballpoint Ink** (`slip-ink`): used only to depict the handwritten prescription Parchi replaces, in the hero's torn slip chip and the Today section's slip illustration. They show today's paper, not a Parchi surface, and are never used for interface chrome.
- Hairlines use porcelain at low alpha on enamel (white at 10–15%) and enamel at 15% on porcelain.

### Named Rules
**The One Ink Per Meaning Rule.** Green means the Parchi line and approval. Scarlet means today's disruption. Amber means pending or attention. Cobalt means delivery. Never use a line ink for decoration.

**The Form Before Colour Rule.** Every state an ink signals is also signalled by line form (dashed, solid, ringed or struck through) or by an icon. Colour alone never carries state.

## Typography

**Sign Font:** Anek Devanagari, using its `wdth` axis (fallback: Nirmala UI, system sans)
**Text Font:** Mukta (fallback: Nirmala UI, system sans)
**LED Font:** Doto (fallback: ui-monospace)

**Character:** Anek is Indian bilingual signage in a single family. Narrowed on the width axis to 88–92%, it gives tall, compact station boards in both scripts. Mukta is a humanist reading face for both scripts. Doto is used only on the token board.

### Hierarchy
- **Display** (700, clamp 2.4–4.6rem, 0.98, width 88%): the hero headline only. Its second clause is set in Parchi green.
- **Headline** (700, clamp 2.1–3.75rem, 1.02, width 88%): section headings. Each is led by a line stub (see Components).
- **Title** (700, clamp 1.6–2.2rem, 1.05, width 90%): the English line of a station name board.
- **Station** (600, 17–18px, width 92%): station names on the hero line, buttons, nav links and the route switch.
- **Sign Hindi** (500, 15px; up to clamp 1.1–1.75rem in the hero): the Devanagari line, always above the English and in Mist or Slate Ink.
- **Body** (Mukta 400, 17–18px, 1.625): explanatory copy, capped at 46–52ch.
- **Label** (600, 13px, 0.12em, uppercase, width 88–90%): line names ("Today's line"), panel captions and list group headings.
- **Tag** (600, 12px, 0.05em, uppercase, width 90%): status tags on flat plates.
- **LED** (Doto 900, 15–30px, 0.14em, tabular): the token board only.

### Named Rules
**The Devanagari Above Rule.** A bilingual sign puts the Devanagari line above the English line, smaller and in the secondary tone. This is the world's signage convention. It is not a kicker.

**The LED Is Only The Board Rule.** Doto appears only on the amber token board. Never use it for headings, numbers in body copy or buttons.

## Layout

The page is a sequence of full-bleed bands that alternate between enamel and porcelain, like a line passing through stations. Content sits in a centred container of 80rem (1280px), with 20px side gutters that grow to 32px from 640px. Sections use 96px of vertical padding, rising to 128px from 1024px. Headings sit 64–80px above their content. Stops on a vertical line are 56px apart.

Lines are horizontal on desktop and vertical on mobile. At 1024px and above, the hero's two route lines run across a six-column grid, with stations as columns. Below that, the same line turns 90° into a vertical track on the left, with station text to its right. Station sections pair the vertical track with a two-column body (copy on the left, illustration plate on the right) on desktop, which stacks on mobile. The hero splits 8/4 on a 12-column grid. The summary moves below the lines on mobile.

### Named Rules
**The Right-Angle Map Rule.** Lines bend only at 45° or 90°. Branches leave a line on a 45° diagonal and settle back to horizontal or vertical. Never use free curves, arcs or arbitrary angles.

## Elevation & Depth

The system is flat. There are no box shadows. Depth comes only from plates overlapping other plates: a porcelain plate set on enamel, or a second plate that rides 8px up over the one above it and is inset 24–48px from its left edge. An overlapping plate gets a 4px enamel border that cuts it out of the plate below, like a printed map layer. The navigation bar uses a 95% deep-enamel fill with a slight backdrop blur so the map can show through as it scrolls under.

The one glow in the system is the LED board's own light: a text glow of amber at 55% within 6px and 25% within 18px. It is emitted light on a device the world depicts, not elevation, and it must not be borrowed for depth anywhere else.

### Named Rules
**The Overlapping Plates Rule.** Show depth by laying plates over each other, never with a soft drop shadow.

## Shapes

Shapes come from transit hardware. Lines are 8px bars with round ends, and delivery branches are drawn at the same 8px trunk weight as the line they leave (the smaller connector diagrams inside illustration plates use 6–8px). Track dashes are 16px with 10px gaps. Inside SVG branch diagrams the dash is 10px with 8px gaps. Stations are porcelain discs with a 5–6px ink ring (24–26px across). Terminus stations are filled with Parchi green. The doctor-approval interchange is larger (34–48px) and has a thick Parchi green ring around a porcelain field with a small enamel core. A suspended terminus is a squared signal-red marker with a heavy X.

Corners are tight on signage and soft on plates. Tags use 4px, service notices and chips 6px, fields 8px, inset panels and the LED board 10px, plates 14px and the large delivery plates 18px. Buttons, the route switch and nav targets are full pills. Coloured plates take a 3px ink border in their line's colour.

## Components

### Buttons
- **Shape:** a full pill (9999px).
- **Primary ("Experience Parchi"):** a Parchi green fill with Deep Enamel text, in the sign face at 700 and width 92%, with a trailing arrow. Padding is 14px × 24px in the hero and 16px × 32px at the final call to action.
- **Hover / Focus:** the fill brightens to Bright Parchi Green and the arrow shifts 2px to the right. Focus shows a 3px LED amber outline offset by 3px.
- **Ghost:** a 1px border of porcelain at 25%, with porcelain text. On hover it gains a 10% white fill. Used for secondary routes such as "See how it works".

### Route Switch (signature)
A pill track with a hairline border of porcelain at 15%, holding two options. Each option leads with a short swatch of its line in its true form: a dashed scarlet swatch for Today and a solid green swatch for With Parchi. The selected option becomes a porcelain pill with enamel text. Choosing a route replays that line's drawing and switches the hero. On load, the hero holds the Today route for 11 seconds and then plays the Parchi line, unless the visitor has already scrolled or clicked, which cancels the autoplay. Under reduced motion the hero opens on the Parchi route. The inactive line dims to 30% opacity and half saturation on desktop and is hidden on mobile.

### Line Heading (signature)
A section heading led by a stub of its section's line: an 8px-tall bar, 40–56px long, in the section's ink and form (a dashed stub for Today, solid for Parchi and cobalt). It is aligned to the first line of text. The second clause usually changes tone, to Parchi green, cobalt or Slate Ink. Follow-on copy is indented 72px so it sits flush with the heading text.

### Station Name Board
A Devanagari line (Sign Hindi, in Mist or Slate Ink) sits above the English line (Title or Station, in Porcelain or Enamel). A station can carry a tag, a service notice or a short note under its name.

### LED Token Board (signature)
A near-black panel with a 6px dot matrix of dim amber, a 1px border of porcelain at 10% and 10px corners. It shows OPD, NOW and WAITING in Doto 900, glowing amber. Each digit has a fixed slot and rolls in by itself when it changes, about every 3.2s. Under reduced motion, it stays still.

### Service Notice
A Signal Red plate with 6px corners, a warning icon and a single 15px semibold porcelain sentence, with no label above it. On the Today line, notices flip in one after another, like departure-board updates. They render only while the Today route is active, so the dimmed inactive Today row shows stations only. The approval stop's note uses the same plate shape filled with Parchi green.

### Delivery Branches (signature)
After the approval interchange, the approved prescription splits into channels, drawn 1:1 at the 8px trunk weight. Each branch leaves on its own path: Parchi green straight on for Audio and WhatsApp, porcelain on a 45° diagonal for the printed A5 sheet, and dashed cobalt straight down, then 45°, for the proposed basic-phone line. The dash marks it as not yet built. Labels are set at 15px and 600 in Porcelain, with the proposed channel in Mist.

### Handwritten Slip
A small torn scrap of hurried ballpoint handwriting: Ballpoint Ink strokes on Slip Paper, 4px corners, tilted about 2°. In the hero it sits under the "Written in seconds" notice. A larger version illustrates the Today section, with a ℞ mark set in the sign face. It shows the illegible slip itself rather than describing it.

### Tags
Uppercase signage tags in condensed caps on a flat plate with 4px corners. There are five variants: plain (Porcelain Deep), signal, parchi and led (amber, for verification needed), plus ghost (a white hairline on enamel).

### Plates
- **Porcelain plate:** 14px corners, Porcelain fill, Enamel text, 20–24px padding, no shadow.
- **Raised enamel plate:** 14px corners, Raised Enamel fill, a 1px border of porcelain at 10% and 24–28px padding.
- **Channel plates:** a 3px border in their line's ink, green for WhatsApp and cobalt for basic phone.

### Inputs / Fields
A white field with a 1px Porcelain Deep border, 8px corners and 10px × 12px padding, with a 13px Slate Ink label above it. The consent row is a green-tinted panel (green at 10% with a 40% green border) with a Deep Parchi Green check box. Segmented choices sit in a white track with 10px corners, and the selected segment is filled with enamel.

### Navigation
A sticky Deep Enamel bar at 95% with a hairline bottom border. It holds the brand mark and wordmark, then sign-face links at 15px in Mist. Each link leads with a small 8px ring station, which fills Parchi green on hover while the link turns porcelain. The primary pill sits at the right. On mobile, the menu opens as a vertical list with green station rings, followed by a full-width primary pill.

### Brand Mark
A folded prescription slip in a 10px-radius tile, whose ruled lines become four Parchi green waveform bars. It appears porcelain on enamel and can be inverted.

## Do's and Don'ts

### Do:
- **Do** show unverified or disrupted state with a dashed line (16px dashes, 10px gaps) and approved state with a solid line. Mark the doctor's approval with the ringed interchange circle.
- **Do** keep the Parchi line dashed up to the interchange and solid after it. Every patient-facing output branches off after the gate.
- **Do** strike through superseded values and show the replacement beside them. Never overwrite a value silently.
- **Do** bend lines only at 45° or 90°, and let branches leave the line on a 45° diagonal.
- **Do** set bilingual signs with Devanagari above English, in the sign face with the width axis at 88–92%.
- **Do** lead each section heading with a stub of its line, in that line's ink and form.
- **Do** draw delivery branches at the trunk weight of the line they leave, each on its own path, and dash any channel that is only proposed.
- **Do** keep every animation (line draw, notice flip, LED roll, reveal, waveform) fully settled under `prefers-reduced-motion`.
- **Do** use the LED amber focus ring (3px, 3px offset) for every focusable element in the world.

### Don't:
- **Don't** use soft drop shadows. Show depth by overlapping plates. The LED board's own glow is the only exception.
- **Don't** put kicker or eyebrow labels above headings, quotes or notices. A heading carries its line stub, a notice speaks for itself, and a speaker is shown with an icon.
- **Don't** signal state by colour alone. Every green, scarlet or amber state also has a line form, an icon or a label.
- **Don't** draw curved or free-angle connectors.
- **Don't** use Doto anywhere except the token board.
- **Don't** extend the earlier ivory, teal and emerald app tokens, or the serif `--font-display` fallback, into new surfaces. Those screens are pending migration to this system.
