# Third-party notices

openGym — Copyright (C) 2026 Duarte Santos.
openGym's own code is licensed under the **GNU AGPL v3.0** (see [LICENSE](LICENSE)).

## App store exception

As an additional permission under section 7 of the AGPL v3.0, the copyright holder permits
distribution of the openGym mobile application through app store platforms (such as the
Apple App Store and Google Play) whose terms of service would otherwise be incompatible
with the AGPL, provided the corresponding source code remains available under the AGPL at
the project repository. This permission applies to the distribution channel only and does
not otherwise limit the license.

## Body diagram geometry

The muscle outlines the body maps are drawn from (`frontend/src/lib/body-paths.js`) are derived
from [**MuscleMap**](https://github.com/melihcolpan/MuscleMap) by Melih Colpan, used under the
**MIT License** and reproduced below. MuscleMap ships its path data as Swift source rather than
`.svg` files; the paths were converted to a JSON module, its sub-group shapes were dropped, and
nothing else about the artwork was changed.

```
MIT License

Copyright (c) 2026 Melih Colpan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Exercise data: MoveKit, the main database

*Exercise data by MoveKit (https://movekit.com), licensed under CC BY 4.0.*

The main exercise database is [**movekit-dev/exercise-database**](https://github.com/movekit-dev/exercise-database).
Its data is under [**CC BY 4.0**](https://creativecommons.org/licenses/by/4.0/); it is **not** covered by
the AGPL. `frontend/scripts/build-movekit.mjs` turns it into `frontend/src/lib/movekit-data.js`,
`frontend/src/exercise-names/movekit/es.js` and part of `api/coach/core/library-data.js`.

**Changes made:** muscles, targets, equipment and movement patterns are in this app's own vocabulary and
partly corrected by hand; an exercise the previous catalogue also has keeps its id there, which
exercise is which being this project's own table (`frontend/scripts/movekit/`); the Spanish names
MoveKit lacks are this project's.

**Its posters and preview videos are not under that licence** and are neither included nor loaded.
Exercises that are only in MoveKit show a RepDB picture where there is one (see below), or the muscle
they train, and a link to their page on movekit.com.

## Exercise data & media: ExerciseDB

openGym obtains both through
[**hasaneyldrm/exercises-dataset**](https://github.com/hasaneyldrm/exercises-dataset), which
licenses them differently. Neither is covered by openGym's AGPL license.

That dataset is itself a redistribution: the content originates from
[**ExerciseDB v1**](https://exercisedb.dev/) by **AscendAPI**. This is verifiable from openGym's
own data — the stored media filenames embed ExerciseDB's `exerciseId` (openGym's `0001` is
`0001-2gPfomN.jpg`; `2gPfomN` is ExerciseDB's id for "3/4 sit-up"), every metadata field matches,
and the instruction sentences are identical apart from stripped `Step:N ` prefixes. See
[issue #5](https://github.com/hasaneyldrm/exercises-dataset/issues/5) on that dataset.

### Metadata & instruction text

The exercise names, attributes and instructions (English in `frontend/src/lib/exercises-data.js`,
other languages in `frontend/src/instr/`, regenerated via `scripts/build-instructions.mjs`)
originate from ExerciseDB v1 and reach openGym through the dataset above, which distributes them
under the MIT license reproduced below. The translations into languages other than English are
openGym's own derivative work and are covered by openGym's AGPL.

```
MIT License

Copyright (c) 2026 Hasan Emir Yıldırım

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation and data files (the "Software"),
to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Images & animations — third-party, not MIT and not AGPL

The exercise thumbnails (180×180) and animations are **not** covered by the MIT license above and
**not** by openGym's AGPL. Their ownership is currently **unresolved**, and openGym states this
plainly rather than guessing:

- The upstream dataset attributes them to **© [Gym visual](https://gymvisual.com/)**, redistributed
  there with that rights holder's written permission — a permission granted to *that dataset* and
  **not transferable**.
- **ExerciseDB/AscendAPI** describes itself as "the original creator and owner" of this content and
  publishes its own [terms](https://exercisedb.io/faq), which permit self-hosting, bundling and
  commercial display, while prohibiting redistribution of the raw dataset or media as a standalone
  or competing content package.

These two claims contradict each other. A clarification has been requested from AscendAPI; this
notice will be updated once the provenance is settled.

**Until then, treat the media as third-party content licensed to neither openGym nor to you.**

**openGym does not redistribute it.** It is not in this repository, not in its history, and not in
the published container images or the Android APK. A self-hosted instance downloads it from the
upstream source on first `docker compose up`; the mobile and demo builds load it from a CDN at
runtime.

If you want to reuse the media — in openGym or anywhere else, commercially or not — **clear it with
the rights holder first**, and keep any attribution that accompanies it intact.

Brazilian Portuguese exercise instructions under
`scripts/instruction-sources/pt-BR.json` and exercise names under
`scripts/exercise-name-sources/pt-BR.json` are original translations of that
English source produced with OpenAI Codex and Anthropic Claude Code
language-model assistance. They are not copied from a separate Portuguese
dataset. Their review status and translation policy are documented alongside
the source files.

## Food data

The food diary (`frontend/src/views/Nutrition.jsx`) reads two catalogues, kept apart from each other
and from the program:

- **Everyday foods** — `frontend/src/lib/food-generics.js`, built by
  `frontend/scripts/build-generic-foods.mjs` from **USDA FoodData Central** (Foundation Foods, SR
  Legacy and FNDDS), U.S. Department of Agriculture, Agricultural Research Service,
  [fdc.nal.usda.gov](https://fdc.nal.usda.gov/). Public domain (CC0 1.0). The Spanish names and the
  selection are this project's; carbohydrates are given without fibre, as on European labels.
- **Products** — `frontend/public/food/products-es.bin`, a gzipped text table of products sold in
  Spain extracted by `frontend/scripts/build-food-pack.mjs` from **Open Food Facts**.
  **© Open Food Facts contributors**, [openfoodfacts.org](https://world.openfoodfacts.org). This file
  is a derivative database made available under the
  [**Open Database License (ODbL) v1.0**](https://opendatacommons.org/licenses/odbl/1-0/), its
  contents under the [Database Contents License](https://opendatacommons.org/licenses/dbcl/1-0/);
  it is **not** covered by the AGPL. Anyone may reuse it under those terms. No product pictures are
  included. The app also asks Open Food Facts for a product when the user presses the button for it.

## Supplementary exercise sources

The import sheet (Library → Import exercises, `frontend/src/lib/supplement-catalogue.js`) reads
exercises from four public sources when the user opens it. Nothing from them is bundled in
this repository or in the app. Each imported exercise keeps its source's credit line.

- **RepDB** — [RepDB/exercise-dataset](https://github.com/RepDB/exercise-dataset), RepDB Free Tier
  licence. Used inside the application with attribution: *Exercise data by RepDB (repdb.co)*. The
  dataset is not republished from this project. The main picture of the built-in exercises listed
  in `frontend/src/lib/exercise-images.js` is loaded from it at runtime, in place of the bundled one.
- **GymBells** — [gellyfish-ai/gymbells-exercises](https://github.com/gellyfish-ai/gymbells-exercises),
  CC BY-NC 4.0. Non-commercial use only: *Exercise illustrations by GymBells
  (gymbells.gellyfish.dev), CC BY-NC 4.0*.
- **LibreFit** — [LibreFitOrg/LibreFit](https://github.com/LibreFitOrg/LibreFit), GPL-3.0 with
  additional terms (author attribution must stay visible; the project logo and name are not
  granted). Credit: *Exercise data from LibreFit (GPL-3.0)*.
- **Exercise API** — [marcmayol/exercise-api](https://github.com/marcmayol/exercise-api) by
  Marc Mayol, read from `https://marcmayol.com/exercise-api/v1/dataset.json`. MIT-style licence
  with mandatory attribution: credit to "Marc Mayol" and a link to the repository must be visible
  to end users. Credit: *Exercise data and illustrations by Marc Mayol
  (github.com/marcmayol/exercise-api)*, shown in the import sheet and kept on every imported
  exercise. Its muscle maps (not used by openGym) derive from react-native-body-highlighter (MIT).
