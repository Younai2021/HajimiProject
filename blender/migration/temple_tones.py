"""Paint the crown part and the layered temple locks on the fitted FBX shell."""
import numpy as np
from scipy.interpolate import PchipInterpolator


def _ease(x, lo, hi):
    f = np.clip((x-lo)/(hi-lo), 0., 1.)
    return f*f*(3.-2.*f)


def _arc(t, knots, values):
    return PchipInterpolator(knots, values)(np.clip(t, knots[0], knots[-1]))


def _bell(distance, width):
    return np.exp(-np.square(distance/width))


def layer_temples(p, c):
    """Point paint plus signed distances for the fine contour pass."""
    x, y, z = p.T
    radius = np.hypot(x,z)
    angle = np.arctan2(np.abs(x),z)
    # The narrow roots first run across the dome, then turn down towards
    # the temple. These two charts follow the same valley on FBX sections.
    arch = y-_arc(angle,
                  [.05,.14,.24,.32,.415,.51,.58,.63,.685,.74,.795],
                  [1.10,1.121,1.134,1.132,1.116,1.084,1.038,.98,.925,.85,.735])
    sweep = _arc(y,
                 [-.32,-.18,.03,.19,.34,.54,.69,.79,.89,.99,1.05],
                 [.941,.998,.997,.968,.912,.852,.804,.766,.716,.622,.57])
    side = (angle-sweep)*radius
    bend = _ease(y,.80,1.02)
    seam = side*(1.-bend)+arch*bend
    root = _ease(y,.85,1.11)
    fall = _ease(y,-.069,.146)*(1.-_ease(y,1.135,1.195))
    fall *= _ease(angle,.065,.185)*(1.-_ease(angle,1.14,1.37))
    # Preserve the inside lining and the separate hairpin.
    fall *= _ease(radius,.32,.525)
    ink = _bell(seam,.009+.014*root)
    shadow = _bell(seam-.026,.044+.017*root)
    lip = _bell(seam+.034,.031+.018*root)
    tone = np.array(c, dtype=float, copy=True)
    tone -= (fall*(.55*ink+.43*shadow))[:,None]*[68,64,68]
    tone += (fall*lip)[:,None]*[23,22,24]

    # Secondary partings measured on the narrow blade next to the bangs
    # and on the broader lock underneath it. Let the lines die in the curl.
    inner = _arc(y,[.05,.22,.44,.64,.79,.89,.99,1.065],
                   [.329,.372,.422,.42,.402,.378,.328,.228])
    mid = _arc(y,[-.065,.13,.29,.39,.54,.64,.79,.975],
                 [.64,.681,.674,.664,.634,.604,.546,.427])
    boundary = (angle-inner)*radius
    fold = (angle-mid)*radius
    lower = _ease(y,.055,.295)*(1.-_ease(y,.94,1.07))
    between = _ease(y,-.06,.285)*(1.-_ease(y,.62,.906))
    blade = lower*(_bell(boundary,.010)+.32*_bell(boundary+.023,.024))
    blade += between*(.84*_bell(fold,.011)+.49*_bell(fold+.024,.032))
    glow = lower*_bell(boundary-.034,.024)+between*_bell(fold-.039,.026)
    tone -= blade[:,None]*[36,34,38]
    tone += glow[:,None]*[14,17,19]

    # A broken reflected band. Each blade catches the light at its own
    # height and the intervening part lines stay in shadow.
    crest = .564+.22*angle
    glint = _ease(y,.44,.61)*(1.-_ease(y,.84,.96))
    glint *= _ease(angle,.3,.42)*(1.-_ease(angle,1.09,1.26))
    for d, width, height, tilt, light in (
        (boundary-.078,.041,.019,.77,[26,34,28]),
        (fold+.054,.021,-.025,.81,[20,27,25]),
        (fold-.074,.051,.004,.25,[26,30,25]),
        (seam-.081,.023,-.028,.87,[19,20,17]),
        (seam-.180,.063,.009,.39,[22,20,19]),
    ):
        lateral = d/width
        vertical = (y-crest-height+tilt*d)/.055
        mark = 1.-_ease(np.abs(lateral)+np.abs(vertical),.67,1.32)
        tone += (mark*glint)[:,None]*light
    # Interpolate distances across the triangles, then evaluate the
    # hairline per fragment. A sub-pixel line in the colour layer alone
    # would vary in width with the density of the scanned surface.
    pen = np.column_stack((seam, boundary, -.0034-.0012*root, fall))
    return np.clip(tone,0.,255.), pen
