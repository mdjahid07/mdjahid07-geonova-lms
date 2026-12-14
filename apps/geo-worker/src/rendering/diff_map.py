"""
Visual diff map: learner geometry (blue) vs answer key (red), with the symmetric
difference hatched. The learner sees *where* they were wrong, not just a number.
Returns PNG bytes.
"""
from __future__ import annotations

import io

import matplotlib

matplotlib.use("Agg")  # headless
import matplotlib.pyplot as plt  # noqa: E402
from shapely.ops import unary_union  # noqa: E402


def render_diff(learner, answer) -> bytes:
    fig, ax = plt.subplots(figsize=(8, 8), dpi=110)

    try:
        answer.boundary.plot(ax=ax, color="#C2382C", linewidth=1.2, label="Answer key")
    except Exception:
        pass
    try:
        learner.boundary.plot(ax=ax, color="#2D6E9E", linewidth=1.2, label="Your submission")
    except Exception:
        pass

    # Symmetric difference (where they disagree), hatched.
    try:
        lu = unary_union(list(learner.geometry))
        au = unary_union(list(answer.geometry))
        sym = lu.symmetric_difference(au)
        if not sym.is_empty:
            import geopandas as gpd

            gpd.GeoSeries([sym], crs=learner.crs).plot(
                ax=ax, facecolor="none", edgecolor="#E4572E", hatch="///", alpha=0.6
            )
    except Exception:
        pass

    ax.set_title("Submission vs answer key")
    ax.legend(loc="upper right", fontsize=8)
    ax.set_axis_off()

    buf = io.BytesIO()
    fig.savefig(buf, format="png", bbox_inches="tight")
    plt.close(fig)
    return buf.getvalue()
