# MrRender - A Powerful Molecular Graphic Studio for Visualization and Analysis. Fast, Efficient and High Quality!

<p align="center">English | <a href="README-zh.md">简体中文</a></p>

<p align="center">
  <img src="4HHB.png" alt="A 4HHB hemoglobin figure made with MrRender, with a central overview connected to enlarged detail views of HEM148 and interacting residues.">
</p>

<p align="center"><em>Figure 1. An example figure made with MrRender in 5 minutes.</em></p>

## Overview

<div align="justify">

MrRender is a molecular graphics studio for turning structural data into clear, publication-ready figures and examining structures along the way. It brings structure inspection, composable representations, measurement, multi-view layout, and geometry-based analysis into one workspace.

MrRender comes in two editions. The **single-file HTML edition** opens directly in Edge or Chrome, runs fully offline, and processes structures in the browser; no account, installation, or network connection is required. The **desktop software edition** is distributed separately as an `.exe` application. The summary below follows the project documentation; the release history covers the single-file HTML builds in this repository.

</div>

### What you can do

<div align="justify">

- **Open, inspect, and organize structures.** Import PDB files, switch models, and work with several objects in one scene. Protein chains, nucleic acids, ligands, lipids, ions, and water become editable layers, with selections by chain, residue, element, atom name, or range.
- **Shape the visual presentation.** Combine `Cartoon`, `Stick`, `Sphere`, `Surface`, `Mesh`, and `Dot` on one layer, each with its own color, opacity, and size. Use 16 Morandi color families with six shades each, adjust background and lighting, or apply outline styles such as `Ink Cartoon` and `Fine Cartoon`.
- **Compare, move, and align structures.** Keep multiple structures in one scene, show or hide them independently, and move or rotate them to compare arrangements. Align sequence-matched protein chains by their Cα atoms and review paired Cα count, sequence identity, and RMSD; only the mobile object moves.
- **Measure and annotate precisely.** Measure distances between atoms or groups from centers of mass or geometry; fit planes for point–plane and plane–plane values. Add labels and tune typography, markers, colors, and placement to keep the figure readable.
- **Compose and export the whole figure.** Create editable detail views for selected regions, style their frames and connectors, and use Whole Figure to reposition the whole composition. Export a high-resolution PNG with measurements, labels, and detail views at output size; save the project as `.mr` or reuse a style as a personal preset.
- **Explore interactions and pockets.** Screen eight classes of geometric interaction candidates, including hydrogen bonds, salt bridges, π–π stacking, halogen bonds, and hydrophobic contacts; filter results, preview contacts on the structure, and export CSV. A separate Tunnels view estimates candidate pockets and possible routes and can turn selected results into editable detail views or pocket layers.

**Scope and credits.** MrRender handles static PDB structures and model switching, not trajectories. Interaction candidates and tunnel/pocket results are geometric estimates from atomic coordinates, not experimental evidence or predictions of biological function. Rendering is powered by [NGL Viewer 2.4.0](https://github.com/nglviewer/ngl); the built-in `4HHB` example comes from [RCSB PDB](https://www.rcsb.org/structure/4HHB).

</div>

<p align="center">
  <img src="Workspace.png" alt="The Workspace of MrRender.">
</p>

<p align="center"><em>Figure 2. The Workspace of MrRender.</em></p>

## Release History

<div align="justify">

Release notes for MrRender `v1.0.0` through `v1.5.6`, listed newest first. Releases numbered `x.y.0` are feature releases; later `x.y.z` builds are patch releases for refinements, fixes and focused enhancements.

</div>

### Release index

<table width="100%" align="center">
  <thead>
    <tr><th width="14%">Version</th><th width="16%">Type</th><th width="70%">Highlights</th></tr>
  </thead>
  <tbody>
    <tr><td>v1.5.6</td><td>Patch</td><td>Detail-view resource cleanup and stable sizing; updated theme examples</td></tr>
    <tr><td>v1.5.5</td><td>Patch</td><td>Resume your editing context; candidate paths across views</td></tr>
    <tr><td>v1.5.4</td><td>Patch</td><td>Editable candidate paths, pocket Mesh layers, outline smoothness</td></tr>
    <tr><td>v1.5.3</td><td>Patch</td><td>Five lighting looks and outlines; Tunnels pocket analysis</td></tr>
    <tr><td>v1.5.2</td><td>Patch</td><td>Batch visibility and styling for measurements and labels; inherited interaction colors</td></tr>
    <tr><td>v1.5.1</td><td>Patch</td><td>Light and dark theme examples; follow-system default; unified contact colors</td></tr>
    <tr><td>v1.5.0</td><td>Feature release</td><td>Geometric screening across eight interaction types; filter candidates by type or residue, preview contacts, export CSV, and create editable interaction detail views</td></tr>
    <tr><td>v1.4.1</td><td>Patch</td><td>Whole Figure mode with export and project support</td></tr>
    <tr><td>v1.4.0</td><td>Feature release</td><td>Marquee selection and labels, linked detail views, 6inf example</td></tr>
    <tr><td>v1.3.2</td><td>Patch</td><td>Curated 4HHB startup example</td></tr>
    <tr><td>v1.3.1</td><td>Patch</td><td>Measurement panel layout and prompt cleanup</td></tr>
    <tr><td>v1.3.0</td><td>Feature release</td><td>Multiple objects, move and align, picking, distance and plane measurements</td></tr>
    <tr><td>v1.2.2</td><td>Patch</td><td>Refined glass panels and buttons; reduced-transparency support</td></tr>
    <tr><td>v1.2.1</td><td>Patch</td><td>High-detail brand mark and favicon; corrected light-theme mark colors</td></tr>
    <tr><td>v1.2.0</td><td>Feature release</td><td>Stacked representations, Morandi palette, projects and personal presets, English UI</td></tr>
    <tr><td>v1.1.0</td><td>Feature release</td><td>Glass redesign, light/dark themes, collapsible panels, export framing fix</td></tr>
    <tr><td>v1.0.0</td><td>Initial release</td><td>Local PDB import, layered editing, classic representations, presets and PNG export</td></tr>
  </tbody>
</table>

---

### v1.5.6 · Patch release

<div align="justify">

- **Detail-view resource cleanup**: Closing a detail view now stops pending renders and actively releases its WebGL rendering context, reducing resource use and stability risks after repeatedly adding and removing detail views.
- **More reliable sizing**: Detail-view dimensions are compared using their actual fractional pixel values, so unchanged views are no longer incorrectly treated as resized when the main canvas redraws. This avoids unnecessary redraws at high DPI or with fractional layouts.
- **Updated theme examples**: The built-in light and dark 4HHB examples now use `Fine Cartoon` lighting with full outlines and include a saved pocket analysis and an additional detail view, making the latest rendering and analysis features easy to try.

</div>

### v1.5.5 · Patch release

<div align="justify">

- **Resume your editing context**: After saving and reopening a `.mr` project, MrRender returns to the detail view or candidate-path editor you were using and restores the pocket currently previewed in `Tunnels`.
- **Candidate paths across views**: While editing the main canvas, `Structure → Candidate paths` lists paths from the main canvas and all visible detail views. Selecting an entry switches to the right view and object and opens its path style editor; the group header jumps to the first path.
- **Detail list sync and legacy compatibility**: Showing, hiding or deleting a detail view now refreshes the Structure list immediately, and tube-style candidate paths together with their visibility switches saved in older projects are restored correctly.

</div>

### v1.5.4 · Patch release

<div align="justify">

- **Editable candidate paths**: Candidate paths produced by `Tunnels` can now be shown, hidden and styled individually from `Structure` (new paths start hidden; use the eye to show them). Choose `3D` or `Foreground` display, a computed grid route or a straight connection, and `Arrow`, `Solid`, `Dashed` or `Dotted` line styles, with control over color, thickness, opacity, arrow size and halo. Settings are saved in `.mr` projects.
- **Pocket results on the canvas**: `Add to Main Canvas` returns the walls of selected pockets to the current composition as editable `Mesh` layers tinted by their source colors. `Make detail` now creates detail views containing only `Mesh` walls, without the previous faded context or automatic residue labels, either one per pocket or combined depending on the chosen layout.
- **Smoother outlines**: `Outline` gains a `Smoothness` control for cleaner curves and corners, while pocket meshes and path halos are no longer double-outlined.

</div>

### v1.5.3 · Patch release

<div align="justify">

- **New lighting and outlines**: Five lighting options join the list: `Ink Cartoon`, `Fine Cartoon`, `Silhouette`, `Soft Surface` and `Matte Studio`. Ink Cartoon and Fine Cartoon remove directional shading; the other three vary surface response and contrast. A new `Outline` control offers `Off`, `Full` (all depth breaks) and `Outer` (silhouette only), with color, width and opacity. Settings can be adjusted per view and are reset to the style's defaults when lighting changes.
- **Tunnels pocket analysis**: The `Interaction` tab becomes `Computation`, with `Interactions` and `Tunnels` sections. In `Tunnels`, choose a protein object and its chains to scan a 1 Å grid and list candidate pockets with approximate volume, wall residues and a possible outward grid route. You can preview the walls and route, keep and revisit multiple analysis runs, tick the pockets you want and export CSV, or create detail views. These are geometric estimates only: all heavy atoms of the selected chains participate (even on hidden layers), but ligands, cofactors, water and other objects are excluded, and the results do not establish a real channel or transport function.
- **Project and export integration**: Existing interaction screening remains under `Computation → Interactions`. Pocket-analysis history, the current selection, candidate paths and outline settings are saved in `.mr` projects, and outlines are included in the on-screen preview and PNG export.

</div>

### v1.5.2 · Patch release

<div align="justify">

- **Batch visibility controls**: `Measurements` and `Labels` display a visible/total count and offer `Show all` / `Hide all` plus `Invert` to reveal, hide or flip all measurements or labels in the current view at once. Batch operations can be undone.
- **Bulk style application**: `Apply type and color to all` now works for measurements as well as labels, but only affects other **visible** items in the current view and only copies the active style category (Label, Line, Atoms, and so on). Each label's text position and each measurement's decimal places remain unchanged.
- **Interaction details inherit source colors**: New detail views created from `Interactions` keep the main-canvas palette: background structures retain their source colors and are faded, while separate spherical sites such as water, ions and extracted metals use source colors. Multi-atom interacting residues are highlighted as element-colored sticks, and labels and distance endpoints use corresponding dark ink tones, with the two ends individually colored when needed. Styles already saved in older projects are not changed. Also fixed the main-canvas loading indicator not updating if a surface finished after switching to a detail view.

</div>

### v1.5.1 · Patch release

<div align="justify">

- **Theme-aware examples and startup appearance**: The default theme now follows the system, with separate 4HHB example projects for light and dark appearance. Startup and `Open example · 4HHB hemoglobin` load a fresh, editable copy for the current theme. Theme buttons still switch immediately, but the choice is no longer remembered: the next launch follows the system again.
- **Consistent interaction type colors**: The eight interaction candidate types now take their colors from selected tones in the Morandi palette instead of hard-coded colors. The new colors are used in candidate lists, canvas previews and newly created interaction details.

</div>

### v1.5.0 · Feature release

<div align="justify">

- **Interaction screening**: A new `Interaction` inspector appears in the sidebar. Choose two non-overlapping partner sets, A and B, by searching and multi-selecting from the current selection, protein/nucleic chains, ligands, ions, lipids, saved selections or whole objects. Partners may include hidden atoms; separate files must already be aligned in the same coordinate system.
- **Eight geometric candidate types**: `Analyze` screens for hydrogen bonds, salt bridges, metal coordination, π–π stacking, cation–π interactions, halogen bonds, water bridges and hydrophobic contacts using static coordinates, connectivity and geometric thresholds, reporting distances and the reason for each hit. These are geometric candidates for review, not experimental evidence or affinity predictions; hydrogen placement, charges, bond order and ring classification can all affect the result.
- **Filter, preview and export**: Filter candidates by interaction type or residue, click any row to preview its contact path on the main canvas (two segments for water bridges), then tick the ones you want. Multiple analysis runs are kept, and each run retains its own selections; analyses can be deleted and `Show more` pages through long lists. Export the full current analysis to CSV, including sites, distances, evidence, selection state and status. Moving or aligning an object marks earlier results as outdated and offers `Reanalyze`.
- **One-click interaction details**: With candidates selected, choose `One detail` or `By region` to create one detail view containing all chosen contacts or separate views grouped automatically by spatial region. New views highlight interacting residues, water and ions automatically and include editable labels and distance measurements; use the `M` and `D` tabs to refine them. Analysis history and the current selection are saved with `.mr` projects.

</div>

### v1.4.1 · Patch release

<div align="justify">

- **Whole Figure mode**: A new `Whole Figure` toolbar button pans and zooms the main canvas, detail views, frames, connectors, labels and measurements as one composition. Drag to pan; use the wheel to zoom around the pointer or `+` / `−` to zoom around the center, from about 10% to 400%. `Reset` or `0` restores the original placement and 100%, while `Esc` or clicking the button again exits and keeps the current arrangement.
- **Integrated throughout**: Whole-figure zoom is applied consistently to detail frames, point sizes, measurements, labels and PNG export. The transform is saved in `.mr` projects and included in undo/redo. Perspective exports keep the camera-to-object distance fixed while zooming, preserving the correct depth relationship.
- **Interface and examples**: Inspector tabs now show a single letter when inactive and expand to the full label when active, freeing space for panel content. The 4HHB startup example gains two detail views with several labels and distance measurements. Narrow-screen toolbars are refined, and switching projection refreshes the camera matrix so the previous state is not briefly reused.

</div>

### v1.4.0 · Feature release

<div align="justify">

- **Flexible selection and marquee**: `New selection` adds element and atom-name filters, supports numbering by PDB residue number or sequential position in a chain, and updates matching atom and residue counts as you type. `Select atoms` passes the matches straight to selection or measurement, while `Add selection` saves them as a separate layer. `Select` mode now supports dragging a rectangle on the main canvas to pick atoms, residues, chains, molecules, objects or Cα atoms from visible representations; `Shift` adds and `Ctrl` toggles.
- **Labels**: In `Measurements → Labels`, pick names by clicking or marquee selection at atom, residue, chain, molecule, object or Cα level, or label the current selection, to auto-generate atom, residue, chain or object labels. Labels can be repositioned by dragging, renamed, styled per item or across labels (font, bold, italic, halo, color, size, opacity), hidden, shown or deleted.
- **Linked detail views**: A new `Details` tab lets you draw a region with `Draw region` on the main canvas and create an independently editable detail view. Drag the `Source` / `Detail` tags to move frames, drag corners to resize, hide or delete views, switch between editing the main canvas and a detail, and use `Match source` to reframe it to the same source region. Source frames, detail frames and connectors each offer line style, color, width and opacity settings; the two frame types also offer corner radius.
- **PNG export**: The export dialog adds `Labels` and `Detail views` switches alongside `Measurements`. Source and detail frames, connectors, detail contents and their labels and measurements are rendered at the final output pixel size, and each annotation category can be excluded independently.
- **Projects and the 6inf example**: `.mr` projects now save labels, detail-view layout and state, and export switches. The MrRender mark in the top-left opens a new built-in `6inf` example; if there are unsaved changes, it asks for confirmation before replacing the scene.
- **Visual base**: The shell returns to the thicker 1.2.1 glass-panel style, extended with the object list, inspector tabs and label tools needed for the new features.

</div>

### v1.3.2 · Patch release

<div align="justify">

- **Curated startup example**: Cold launch now opens a configured 4HHB project instead of applying a default preset to raw PDB. It uses the cool-gray `Minimal Mono` palette, nine layers (including two custom selection overlays) and a distance annotation with two decimal places, with its own saved view. No `Project opened` toast appears at startup; manually opening another project still shows it. In this release, `Open example · 4HHB hemoglobin` still loads a plain PDB with defaults.

</div>

### v1.3.1 · Patch release

<div align="justify">

- **Measurement panel cleanup**: Spacing is unified across sections, an empty measurement list no longer takes up space, and line spacing is easier to read. The `New measurement` section shows the selected point summary only after point A exists, removing the persistent generic instructions. Measurement, point selection and geometry behavior are unchanged.

</div>

### v1.3.0 · Feature release

<div align="justify">

- **Multi-object workspace**: `Open` can select multiple PDB files at once and replace the scene with them, while `Add PDB` or `Shift`-drop appends multiple structures to the existing scene. A failed load leaves the existing scene untouched. The object list switches the active object and shows, hides or removes entries; each object has its own layers, colors and visibility while background, lighting and brightness remain shared.
- **Move object and Align**: In `Move object` mode, left-drag translates, right-drag rotates around the object center and `Shift`+left-drag adjusts depth; `Reset object` resets the transform. `Align` pairs two protein chains from different objects by sequence, superposes their Cα backbones while moving only the mobile object, and reports paired Cα count, sequence identity and RMSD. Moved objects are reflected in fit-to-canvas, measured values and annotations.
- **Multi-level Select**: The new `Select` tool picks atoms, residues, chains, molecules, objects or Cα atoms. `Shift` adds and `Ctrl` toggles (`Ctrl`-click a picked atom to remove it). `Save layer` turns the selection into an editable, colorable layer; the selection can also go straight to measurements.
- **Distance and plane measurements**: The new `Measurements` tab measures between points or groups using center of mass or geometric center, or fits a plane through at least three non-collinear atoms. It supports point-to-point, point-to-plane and plane-to-plane (center distance or mean separation) values in Å with two decimals by default. Measurements follow moved objects and can be shown, hidden, deleted and restored with undo/redo.
- **Editable annotations and export**: Each measurement separately styles `Label`, `Line`, `Atoms`, `Centers` and `Planes`: font, bold, italic and halo for text; line style and width; marker shape and size; colors, opacity, label offset and decimal places. The 16 Morandi color families are available. PNG export gains a `Measurements` option to composite visible annotations into the image.
- **Project format**: `.mr` moves to v2 and stores multiple original PDBs, object poses, layers, measurements, the current selection and export settings. It still opens v1 projects; v2 projects require v1.3.0 or later.

</div>

### v1.2.2 · Patch release

<div align="justify">

- **Glass refinements**: Glass panels get reworked top highlights, bottom reflections, edge highlights and layered shadows, with lower fill opacity and less background blur so the canvas shows through more. Buttons, the view bar and tool controls gain clearer hover and pressed feedback. When the system requests reduced transparency, the view bar and tool controls also drop blur for solid fills. No JavaScript behavior changes.

</div>

### v1.2.1 · Patch release

<div align="justify">

- **New brand mark**: The header badge and favicon both switch to a more detailed multicolor vector artwork, and the gray-brown desaturating filter is removed in the light theme so the original colors show directly. The dark theme keeps its gold filter. Apart from version labels and brand styling, there are no functional logic changes.

</div>

### v1.2.0 · Feature release

<div align="justify">

- **Stacked representations**: Each layer can enable multiple `Cartoon`, `Stick`, `Sphere`, `Surface`, `Mesh` and `Dot` representations at once, each with its own color, color scheme, opacity and size. Checkboxes toggle each one independently; unchecking hides it without losing settings. Built-in presets such as `Cryo-EM` and `Scientific Glass` are now built from multiple independently switchable representations, such as Cartoon with a translucent Surface overlay.
- **Morandi palette**: 16 Morandi color families, six shades each, plus a custom picker; several built-in presets adopt the softer palette, all 12 preset thumbnails are refreshed, and background swatches shift to softer tones. The interface also adopts a new blue-gray and gray-green palette.
- **Self-contained `.mr` projects**: `Save` and `Ctrl+S` store the original PDB, model, layers and multi-representation settings, selections, camera orientation, projection mode and export settings in one `.mr` file; `Open`, `Ctrl+O` or drag-and-drop restores it for editing.
- **Personal preset library (`.mrpreset`)**: The `Library` gains a `Personal` section. Save the current colors, representations, visibility and lighting as a preset and apply it by component type and order of occurrence. Import, export backups, automatically suffix duplicate names on import and confirm deletions; presets persist in browser local storage (or only for the session if storage is unavailable). Applying a preset never stores coordinates or atom indices.
- **English UI and export details**: The interface, help and error messages are fully in English, with the subtitle `Molecular Graphics Studio`. Export remembers the last frame zoom and antialiasing settings for the session; choosing a transparent canvas background now enables transparent export as well.

</div>

### v1.1.0 · Feature release

<div align="justify">

- **New glass visual language**: A deep blue gradient backdrop, soft glows, translucent rounded glass panels and pill-shaped controls replace the old flat white interface. The default is dark glass, with a unified icon, shadow, accent color and motion system.
- **Theme switching**: Light glass, dark glass and follow-system modes are available in the top bar. The interface follows system appearance changes live and remembers the choice. Themes affect only the surrounding UI, not the molecular canvas background, colors or exported image.
- **Collapsible panels and narrow screens**: Desktop users can collapse or expand Structure, Appearance and the presets dock. On narrow screens the bottom navigation uses one drawer at a time, `Esc` closes it, and mobile panels close before entering focus mode. Preset controls and collapse buttons gain proper state and accessibility attributes.
- **Reduced motion and export framing**: `prefers-reduced-motion` disables transitions and makes preset scrolling instant; `prefers-reduced-transparency` removes glass blur and uses a more solid fallback fill. Export now captures and restores the pre-export viewport ratio and camera distance, keeping cropped framing consistent under the new panel layout and different aspect ratios.

</div>

### v1.0.0 · Initial release

<div align="justify">

- **Local PDB molecular graphics workbench**: A self-contained single HTML file that opens with the built-in `4HHB.pdb` human hemoglobin example. Drop or choose `.pdb`, `.ent` or `.pdb1` files and switch between models. Structures are parsed and rendered entirely on your device, without external services.
- **Automatic layers and selections**: Automatically groups protein chains, nucleic acids, ligands, lipids, ions, water and custom selections; supports show/hide, folding, double-click focus, and custom range selections by chain, residue name and residue number. Shows chain, residue and atom counts.
- **Six representations and color schemes**: `Cartoon`, `Stick`, `Sphere`, `Surface`, `Mesh` and `Dot`, with coloring by chain, custom color, element, secondary structure, rainbow gradient, hydrophobicity or B-factor, plus opacity and size/thickness controls.
- **Lighting, backgrounds and presets**: Four lighting presets (`Soft`, `Studio`, `Flat`, `Contrast`), brightness, background colors or transparency, and 12 original style presets such as `Nature Classic`, `Cryo-EM`, `Scientific Glass` and `Dark Studio`. Presets apply across the scene while preserving layer visibility.
- **View editing and PNG export**: Rotation, pan, zoom, fit, auto-rotate, orthographic/perspective toggle, focus mode and 40-step undo/redo. Export PNG at preset aspect ratios or custom 64–8192 dimensions with frame zoom, transparency and antialiasing, without UI chrome.

</div>
