# Our own Hokie Stone: a squared-random ashlar pattern drawn from numbers alone, so no photograph is needed. Courses are
# 4, 8, 12 and 16 inches high with 3/4 inch joints, and 15% of the stones are dark, as in the stone's masonry rules. It
# repeats without a seam. make.py calls stone(); the fixed seed makes the same picture every time.
import numpy as np

N = 1024            # pixels across the picture
M = 2.4384          # metres it covers, both ways (8 feet)
GW, GH = 48, 24     # the layout grid: cells 2 inches wide and 4 inches high
JOINT = 0.0095      # metres: half a mortar joint

# grey, buff, pink and dark, with the share of stones; the two dark ones make 15%
STONES = [((151, 148, 139), .20), ((134, 131, 123), .18), ((169, 165, 154), .14), ((168, 154, 128), .12),
          ((148, 133, 105), .09), ((158, 144, 136), .07), ((141, 129, 124), .05), ((85, 84, 79), .09),
          ((99, 96, 90), .06)]
MORTAR = (179, 171, 155)


def layout(R):
    occupied = -np.ones((GH, GW), int)
    stones = []
    for y in range(GH):
        for x in range(GW):
            if occupied[y, x] >= 0:
                continue
            free = 0
            while free < GW and occupied[y, (x + free) % GW] < 0:
                free += 1
            h = int(R.choice([1, 2, 3, 4], p=[.24, .46, .22, .08]))
            h = min(h, GH - y)
            w = int(np.clip(round(h * 2 * R.uniform(.9, 2.1)), 3, 11))
            w = min(w, free)
            if free - w < 3:
                w = free
            while h > 1 and any(occupied[y + j, (x + i) % GW] >= 0 for j in range(h) for i in range(w)):
                h -= 1
            for j in range(h):
                for i in range(w):
                    occupied[y + j, (x + i) % GW] = len(stones)
            stones.append((x, y, w, h))
    return occupied, stones


def stone():
    """The colour of the wall (N x N x 3, 0..255, sRGB) and its ambient occlusion (N x N, 0..1)."""
    R = np.random.default_rng(7)
    occupied, stones = layout(R)

    def noise(beta, lo=1):  # smooth noise that wraps round, so the picture does too
        f = np.fft.fftfreq(N) * N
        r = np.hypot(*np.meshgrid(f, f))
        r[0, 0] = 1
        a = r ** -beta
        a[r < lo] = 0
        v = np.real(np.fft.ifft2(np.fft.fft2(R.standard_normal((N, N))) * a))
        return v / v.std()

    # the joints wander a little: each pixel looks its stone up from a slightly shifted place
    warp, warp2 = noise(2.2, 4) * 2.2, noise(2.2, 4) * 2.2
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    px, py = (xx + warp) % N, (yy + warp2) % N
    ids = occupied[(py * GH / N).astype(int) % GH, (px * GW / N).astype(int) % GW]
    mx, my = px * M / N, py * M / N
    cw, ch = M / GW, M / GH
    dist, u, v = np.zeros((N, N)), np.zeros((N, N)), np.zeros((N, N))
    for k, (x, y, w, h) in enumerate(stones):
        m = ids == k
        a = (mx[m] - x * cw) % M
        b = my[m] - y * ch
        dist[m] = np.minimum(np.minimum(a, w * cw - a), np.minimum(b, h * ch - b))
        u[m], v[m] = a - w * cw / 2, b - h * ch / 2
    face = dist > JOINT

    pick = R.choice(len(STONES), len(stones), p=[share for _, share in STONES])
    col, height = np.zeros((N, N, 3)), np.zeros((N, N))
    n1, n2, n3 = noise(1.8, 3), noise(1.0, 20), noise(.3, 60)
    cell = np.zeros((N, N))
    for k, (x, y, w, h) in enumerate(stones):
        m = ids == k
        col[m] = np.array(STONES[pick[k]][0], float) * R.uniform(.97, 1.11)
        # a split face: seven flat facets, each at its own tilt
        pts = np.c_[R.uniform(-w * cw / 2, w * cw / 2, 7), R.uniform(-h * ch / 2, h * ch / 2, 7)]
        slope, z = R.uniform(-.22, .22, (7, 2)), R.uniform(.012, .034, 7)
        at = np.c_[u[m], v[m]] + np.c_[n1[m], n2[m]] * .012
        i = ((at[:, None] - pts[None]) ** 2).sum(2).argmin(1)
        height[m] = z[i] + ((at - pts[i]) * slope[i]).sum(1)
        cell[m] = R.uniform(-1, 1, 7)[i]
    edge = np.clip((dist - JOINT) / .018, 0, 1)
    height = np.where(face, height * (.35 + .65 * edge) + edge * .008 + n1 * .003 + n2 * .0015, n2 * .001)

    col = col * (1 + .07 * n1[..., None] * .6 + .05 * n2[..., None] + .035 * n3[..., None] + .05 * cell[..., None])
    col = np.where(face[..., None], col, np.array(MORTAR, float) * (1 + .05 * n3[..., None]))

    # what lies lower than its surroundings gets less light: the joints and the hollows of the faces
    f = np.fft.fftfreq(N)
    g = np.exp(-2 * (np.pi * 9) ** 2 * (f[None, :] ** 2 + f[:, None] ** 2))
    blur = np.real(np.fft.ifft2(np.fft.fft2(height) * g))
    ao = np.clip(1 - np.maximum(blur - height, 0) * 28, .55, 1)
    return np.clip(col, 0, 255).astype(np.uint8), ao
