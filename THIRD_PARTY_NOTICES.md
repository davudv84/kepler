# Third-party notices

## Kepler light curves (MAST)

`data/features.csv` and `src/data/*.json` are derived from Kepler Data Release 25 light curves.

> This paper includes data collected by the Kepler mission and obtained from the MAST data archive at the
> Space Telescope Science Institute (STScI). Funding to US Institutions for the Kepler mission was provided
> by the NASA Science Mission Directorate. STScI is operated by the Association of Universities for
> Research in Astronomy, Inc., under NASA contract NAS5-26555.

(Wording requested by MAST: https://archive.stsci.edu/publishing/mission-acknowledgements)

## Kepler DR25 Robovetter tables

Labels, flags, timing and fit geometry come from https://github.com/nasa/kepler-robovetter at commit
`0266fad7a1ce50be01ff8e08d805c098b53fcd82`. No Robovetter code is included here. That repository names no
standard licence; its README carries this notice, a warranty disclaimer and an indemnity clause:

> Copyright © 2017 United States Government as represented by the Administrator of the National Aeronautics
> and Space Administration. All Rights Reserved.
>
> NASA acknowledges the SETI Institute's primary role in authoring and producing the Kepler Robovetter under
> Cooperative Agreement Number NNX13AD01A

Please cite Thompson et al. 2018, ApJS, 235, 38: http://adsabs.harvard.edu/abs/2018ApJS..235...38T

## Geist typeface

The production build embeds Geist (`@fontsource-variable/geist`), SIL Open Font License 1.1. Full text:
[`LICENSES/Geist-OFL-1.1.txt`](LICENSES/Geist-OFL-1.1.txt).

## Build and analysis tools

Installed from npm and PyPI, not included here: Vite, vite-plugin-singlefile and Vitest (MIT), TypeScript
(Apache-2.0); NumPy, SciPy, scikit-learn, Astropy and joblib.
