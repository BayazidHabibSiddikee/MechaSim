import numpy as np
import matplotlib.pyplot as plt

F1 = 50.0
FS = 10_000.0
TD = 2e-6
VDC_NOM = 400.0
VDC_MIN = 320.0
VO_TARGET = 230.0
MA_NOM = np.sqrt(2) * VO_TARGET / VDC_NOM

RA = 26.45
RB = 20.0
LB = 35e-3

LF = 2e-3
FC = 1000.0
CF = 1.0 / ((2.0 * np.pi * FC) ** 2 * LF)

TSIM = 0.30
DT = 1e-6
T_SS_START = 0.20

def apply_deadtime(cmd, td_steps):
    out = cmd.copy()
    for k in range(1, td_steps + 1):
        out[k:] &= cmd[:-k]
    out[:td_steps] = False
    return out


def generate_gates(t, ma, mode="unipolar", td=TD):
    phase = (t * FS) % 1.0
    v_tri = 4.0 * np.abs(phase - 0.5) - 1.0
    v_ref = ma * np.sin(2.0 * np.pi * F1 * t)
    sa_ideal = v_ref >= v_tri
    if mode == "unipolar":
        sb_ideal = (-v_ref) >= v_tri
    elif mode == "bipolar":
        sb_ideal = ~sa_ideal
    else:
        raise ValueError("mode must be 'unipolar' or 'bipolar'")
    td_steps = int(round(td / DT))
    g1 = apply_deadtime(sa_ideal, td_steps)
    g4 = apply_deadtime(~sa_ideal, td_steps)
    g3 = apply_deadtime(sb_ideal, td_steps)
    g2 = apply_deadtime(~sb_ideal, td_steps)
    return g1, g4, g3, g2, v_ref, v_tri

def sim_unfiltered_load_a(t, vdc, g1, g4, g3, g2):
    v_inv = np.zeros_like(t)
    v_inv[g1 & g2] = vdc
    v_inv[g3 & g4] = -vdc
    i_load = v_inv / RA
    return v_inv, i_load


def sim_unfiltered_load_b(t, vdc, g1, g4, g3, g2):
    n = len(t)
    v_inv = np.zeros(n)
    i_load = np.zeros(n)
    i = 0.0
    for k in range(n):
        if g1[k]:
            va = vdc
        elif g4[k]:
            va = 0.0
        else:
            va = 0.0 if i > 0.0 else (vdc if i < 0.0 else 0.5 * vdc)
        if g3[k]:
            vb = vdc
        elif g2[k]:
            vb = 0.0
        else:
            vb = vdc if i > 0.0 else (0.0 if i < 0.0 else 0.5 * vdc)
        v = va - vb
        v_inv[k] = v
        i_load[k] = i
        i += DT * (v - RB * i) / LB
    return v_inv, i_load


def sim_filtered(t, vdc, g1, g4, g3, g2, load_type="A"):
    n = len(t)
    v_inv = np.zeros(n)
    v_out = np.zeros(n)
    i_load = np.zeros(n)
    i_l = 0.0
    v_c = 0.0
    i_b = 0.0
    for k in range(n):
        if g1[k]:
            va = vdc
        elif g4[k]:
            va = 0.0
        else:
            va = 0.0 if i_l >= 0.0 else vdc
        if g3[k]:
            vb = vdc
        elif g2[k]:
            vb = 0.0
        else:
            vb = vdc if i_l >= 0.0 else 0.0
        v = va - vb
        v_inv[k] = v
        v_out[k] = v_c
        if load_type == "A":
            i_o = v_c / RA
            i_load[k] = i_o
            i_l += DT * (v - v_c) / LF
            v_c += DT * (i_l - i_o) / CF
        else:
            i_load[k] = i_b
            i_l += DT * (v - v_c) / LF
            v_c += DT * (i_l - i_b) / CF
            i_b += DT * (v_c - RB * i_b) / LB
    return v_inv, v_out, i_load

def analyze_fft(t, sig, f_max=50_000.0):
    mask = t >= T_SS_START
    w = sig[mask]
    n = len(w)
    spec = np.fft.rfft(w)
    freqs = np.fft.rfftfreq(n, d=DT)
    rms_mag = np.sqrt(2.0) * np.abs(spec) / n
    rms_mag[0] = np.abs(spec[0]) / n
    df = freqs[1] - freqs[0]
    b1 = int(round(F1 / df))
    b3 = int(round(3 * F1 / df))
    b5 = int(round(5 * F1 / df))
    v1 = rms_mag[b1]
    v3 = rms_mag[b3]
    v5 = rms_mag[b5]
    v_rms_total = np.sqrt(np.mean(w ** 2))
    band = (freqs > F1 * 1.5) & (freqs <= f_max)
    thd_band = np.sqrt(np.sum(rms_mag[band] ** 2)) / v1 * 100.0
    thd_total = np.sqrt(max(0.0, v_rms_total ** 2 - v1 ** 2)) / v1 * 100.0
    return {
        "V_rms": v_rms_total,
        "V1_rms": v1,
        "V3_rms": v3,
        "V3_pct": 100.0 * v3 / v1,
        "V5_rms": v5,
        "V5_pct": 100.0 * v5 / v1,
        "THD_50k": thd_band,
        "THD_all": thd_total,
        "freqs": freqs,
        "rms_mag": rms_mag,
    }

def main():
    t = np.arange(0.0, TSIM, DT)
    print(f"Analytical: ma = {MA_NOM:.4f}, C = {CF*1e6:.4f} uF, N = {len(t)} samples")

    g1_u, g4_u, g3_u, g2_u, vref, vtri = generate_gates(t, MA_NOM, "unipolar", TD)
    g1_b, g4_b, g3_b, g2_b, _, _ = generate_gates(t, MA_NOM, "bipolar", TD)

    vinv_uA, i_uA = sim_unfiltered_load_a(t, VDC_NOM, g1_u, g4_u, g3_u, g2_u)
    vinv_uB, i_uB = sim_unfiltered_load_b(t, VDC_NOM, g1_u, g4_u, g3_u, g2_u)
    vinv_bA, _ = sim_unfiltered_load_a(t, VDC_NOM, g1_b, g4_b, g3_b, g2_b)
    fft_bA = analyze_fft(t, vinv_bA)
    fft_uA = analyze_fft(t, vinv_uA)
    fft_uB = analyze_fft(t, vinv_uB)

    _, vo_fA, io_fA = sim_filtered(t, VDC_NOM, g1_u, g4_u, g3_u, g2_u, "A")
    _, vo_fB, io_fB = sim_filtered(t, VDC_NOM, g1_u, g4_u, g3_u, g2_u, "B")
    fft_fA = analyze_fft(t, vo_fA)
    fft_fB = analyze_fft(t, vo_fB)

    g1_0, g4_0, g3_0, g2_0, _, _ = generate_gates(t, MA_NOM, "unipolar", 0.0)
    _, vo_fA_ideal, io_fA_ideal = sim_filtered(t, VDC_NOM, g1_0, g4_0, g3_0, g2_0, "A")
    fft_fA_ideal = analyze_fft(t, vo_fA_ideal)

    _, vo_320A, io_320A = sim_filtered(t, VDC_MIN, g1_u, g4_u, g3_u, g2_u, "A")
    fft_320A = analyze_fft(t, vo_320A)

    ss = t >= T_SS_START

    print("\n================ Q3: BIPOLAR vs UNIPOLAR (LOAD A, UNFILTERED) ================")
    for label, res in [("Bipolar ", fft_bA), ("Unipolar", fft_uA)]:
        print(f"{label} | V_rms={res['V_rms']:6.2f} V | V1_rms={res['V1_rms']:6.2f} V | "
              f"V3={res['V3_rms']:5.2f} V ({res['V3_pct']:.2f}%) | "
              f"V5={res['V5_rms']:5.2f} V ({res['V5_pct']:.2f}%) | "
              f"THD(50k)={res['THD_50k']:6.2f}% | THD(all)={res['THD_all']:6.2f}%")

    print("\n================ Q4 & Q5: FILTERED PERFORMANCE (UNIPOLAR) ====================")
    rows = [
        ("400V Load A (td=2us)", fft_fA, np.max(np.abs(io_fA[ss]))),
        ("400V Load B (td=2us)", fft_fB, np.max(np.abs(io_fB[ss]))),
        ("400V Load A (td=0us)", fft_fA_ideal, np.max(np.abs(io_fA_ideal[ss]))),
        ("320V Load A (td=2us)", fft_320A, np.max(np.abs(io_320A[ss]))),
    ]
    for label, res, ipk in rows:
        print(f"{label:22s} | Vo_rms={res['V_rms']:6.2f} V | V1={res['V1_rms']:6.2f} V | "
              f"THD={res['THD_50k']:5.2f}% | V3/V1={res['V3_pct']:4.2f}% | Ipk={ipk:5.2f} A")

    z = (t >= 0.2050) & (t <= 0.2052)
    fig, ax = plt.subplots(3, 1, figsize=(9, 6), sharex=True)
    ax[0].plot(t[z]*1e3, vref[z], label="+v_ref")
    ax[0].plot(t[z]*1e3, -vref[z], "--", label="-v_ref")
    ax[0].plot(t[z]*1e3, vtri[z], color="gray", lw=0.9, label="Carrier (10 kHz)")
    ax[0].set_ylabel("Amplitude"); ax[0].legend(loc="upper right"); ax[0].grid(True)
    ax[0].set_title("Q2: Unipolar SPWM Reference/Carrier & Complementary Gate Pulses (td = 2 us)")
    ax[1].step(t[z]*1e3, g1_u[z], where="post", label="Q1 (Leg A Top)")
    ax[1].step(t[z]*1e3, g4_u[z] - 1.3, where="post", label="Q4 (Leg A Bottom, offset)")
    ax[1].set_ylabel("Leg A"); ax[1].legend(loc="upper right"); ax[1].grid(True)
    ax[2].step(t[z]*1e3, g3_u[z], where="post", label="Q3 (Leg B Top)")
    ax[2].step(t[z]*1e3, g2_u[z] - 1.3, where="post", label="Q2 (Leg B Bottom, offset)")
    ax[2].set_ylabel("Leg B"); ax[2].set_xlabel("Time (ms)"); ax[2].legend(loc="upper right"); ax[2].grid(True)
    plt.tight_layout(); plt.savefig("fig_Q2_gate_pulses.png", dpi=300)

    w2 = (t >= 0.26) & (t <= 0.30)
    fig, ax = plt.subplots(3, 1, figsize=(9, 7), sharex=True)
    ax[0].plot(t[w2]*1e3, vinv_uA[w2], lw=0.4)
    ax[0].set_ylabel("V_inv (V)"); ax[0].set_title("Q2: Unfiltered Unipolar Inverter Voltage & Load Currents (Vdc=400V)"); ax[0].grid(True)
    ax[1].plot(t[w2]*1e3, i_uA[w2], lw=0.4, color="tab:orange")
    ax[1].set_ylabel("I_LoadA (A)"); ax[1].grid(True)
    ax[2].plot(t[w2]*1e3, i_uB[w2], lw=1.1, color="tab:green")
    ax[2].set_ylabel("I_LoadB (A)"); ax[2].set_xlabel("Time (ms)"); ax[2].grid(True)
    plt.tight_layout(); plt.savefig("fig_Q2_unfiltered_waveforms.png", dpi=300)

    f_mask = fft_bA["freqs"] <= 30_000
    fig, ax = plt.subplots(2, 1, figsize=(9, 6), sharex=True)
    ax[0].plot(fft_bA["freqs"][f_mask]/1e3, fft_bA["rms_mag"][f_mask], lw=0.9, color="tab:red")
    ax[0].set_title(f"Q3: Bipolar SPWM FFT (Load A, Unfiltered) -- THD = {fft_bA['THD_50k']:.1f}%")
    ax[0].set_ylabel("V_rms (V)"); ax[0].grid(True)
    ax[1].plot(fft_uA["freqs"][f_mask]/1e3, fft_uA["rms_mag"][f_mask], lw=0.9, color="tab:blue")
    ax[1].set_title(f"Q3: Unipolar SPWM FFT (Load A, Unfiltered) -- THD = {fft_uA['THD_50k']:.1f}%")
    ax[1].set_ylabel("V_rms (V)"); ax[1].set_xlabel("Frequency (kHz)"); ax[1].grid(True)
    plt.tight_layout(); plt.savefig("fig_Q3_fft_comparison.png", dpi=300)

    fig, ax = plt.subplots(2, 1, figsize=(9, 6), sharex=True)
    ax[0].plot(t[w2]*1e3, vo_fA[w2], label=f"Load A: Vo={fft_fA['V_rms']:.1f}V, THD={fft_fA['THD_50k']:.2f}%")
    ax[0].plot(t[w2]*1e3, vo_fB[w2], "--", label=f"Load B: Vo={fft_fB['V_rms']:.1f}V, THD={fft_fB['THD_50k']:.2f}%")
    ax[0].set_ylabel("Output Voltage Vo (V)"); ax[0].set_title("Q4/Q5: Post-LC-Filter Output Voltage & Current (Vdc=400V, L=2mH, C=12.67uF)")
    ax[0].legend(); ax[0].grid(True)
    ax[1].plot(t[w2]*1e3, io_fA[w2], label="Load A Current (Resistive, in-phase)")
    ax[1].plot(t[w2]*1e3, io_fB[w2], "--", label="Load B Current (R-L, lagging 28.8 deg)")
    ax[1].set_ylabel("Load Current (A)"); ax[1].set_xlabel("Time (ms)"); ax[1].legend(); ax[1].grid(True)
    plt.tight_layout(); plt.savefig("fig_Q4_Q5_filtered_waveforms.png", dpi=300)

    print("\nSaved: fig_Q2_gate_pulses.png, fig_Q2_unfiltered_waveforms.png, fig_Q3_fft_comparison.png, fig_Q4_Q5_filtered_waveforms.png")


if __name__ == "__main__":
    main()
