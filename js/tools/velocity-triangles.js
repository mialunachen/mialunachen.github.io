/*
  Velocity triangle plotter (content/tools/velocity-triangles.md, markup in layouts/partials/tools/velocity-triangles.html).

  Geometry: x is tangential (positive along U), y is axial (positive in the flow direction, drawn down the page).
  Internally every angle is signed and positive along U; the default "Dixon" display convention shows β (and w_θ)
  positive against U instead. In non-dimensional mode U = 1, so every velocity is a fraction of U.

  Mixed flow (composite only): the radius changes through the rotor, so the inlet and exit triangles have different
  blade speeds, U_exit = U_inlet · r_exit / r_inlet, and y is the meridional direction (c_m in place of cₓ).
  The reference blade speed (the U typed in, the non-dimensional unit, and the U in φ and ψ) is the rotor exit for
  a compressor and the rotor inlet for a turbine, as in Dixon.
*/
(function () {
	'use strict';

	const root = document.getElementById('vt');
	if (!root) return;

	const $ = (id) => document.getElementById('vt-' + id);
	const DEG = Math.PI / 180;
	const FT_PER_M = 3.280839895;
	const IN_PER_M = 39.37007874;
	const COLORS = ['#2563eb', '#ea580c'];
	const INK = '#27272a';
	const MUTED = '#71717a';
	const FAINT = '#a1a1aa';
	const GRID = '#ececef';
	const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
	const UNITS = {
		SI: { vel: 'm/s', len: 'm', work: 'kJ/kg', perWork: 1e-3 },
		US: { vel: 'ft/s', len: 'in', work: 'Btu/lbm', perWork: 1 / 25037 },
	};
	// Each "define by" option: the two quantities typed in.
	const DEFS = {
		'cx-alpha': ['cx', 'alpha'],
		'cx-beta': ['cx', 'beta'],
		'alpha-beta': ['alpha', 'beta'],
		'cx-ct': ['cx', 'ct'],
		'c-alpha': ['c', 'alpha'],
		'w-beta': ['w', 'beta'],
	};
	const VEL = { cx: true, ct: true, c: true, w: true };
	const EXAMPLES = {
		'comp-r70': { machine: 'compressor', phi: 0.5, psi: 0.4, R: 0.7 },
		'comp-r30': { machine: 'compressor', phi: 0.5, psi: 0.4, R: 0.3 },
		'comp-r50': { machine: 'compressor', phi: 0.5, psi: 0.4, R: 0.5 },
		'turb-r50': { machine: 'turbine', phi: 0.6, psi: 2, R: 0.5 },
		'turb-r0': { machine: 'turbine', phi: 0.6, psi: 2, R: 0 },
		'comp-fv': { machine: 'compressor', phi: 0.5, psi: 0.4, R: 0.5, span: true },
		// Mixed flow, each triangle typed in: [define by, value a, value b], velocities as fractions of the reference U,
		// β in the Dixon convention.
		'mf-comp': { machine: 'compressor', rr: 1.4, stations: [['cx-alpha', 0.45, 0], ['cx-beta', 0.4, 40]] },
		'cf-comp': { machine: 'compressor', rr: 2, stations: [['cx-alpha', 0.3, 0], ['cx-beta', 0.25, 30]] },
		'rad-turb': { machine: 'turbine', rr: 0.5, stations: [['cx-beta', 0.25, 0], ['cx-alpha', 0.3, 0]] },
		single: { single: true },
	};

	const form = $('form');
	const svg = $('svg');
	const fig = $('figure');
	const results = $('results');
	const keyed = Array.from(root.querySelectorAll('[data-key]'));

	// ---------- reading the controls ----------

	function radio(name) {
		const el = form.querySelector('input[name="' + name + '"]:checked');
		return el ? el.value : null;
	}

	function setRadio(name, value) {
		const el = form.querySelector('input[name="' + name + '"][value="' + value + '"]');
		if (el) el.checked = true;
	}

	function num(id) {
		const v = $(id).value.trim();
		return v === '' ? NaN : Number(v);
	}

	function state() {
		const mode = radio('mode');
		const machine = radio('machine');
		return {
			mode,
			scale: radio('scale'),
			machine,
			mixed: mode === 'composite' && radio('flow') === 'mixed',
			ref: machine === 'turbine' ? 0 : 1, // station of the reference blade speed in mixed flow
			units: $('units').value,
			uin: $('uin').value,
			define: $('define').value,
			layout: $('layout').value,
			conv: $('conv').value,
			span: radio('span'),
			vortex: $('vortex').value,
			labels: [$('lab-0').value.trim() || '1', $('lab-1').value.trim() || '2'],
			show: { angles: $('angles').checked, values: $('values').checked, dims: $('dims').checked, grid: $('grid').checked },
		};
	}

	const betaSign = (st) => (st.conv === 'dixon' ? -1 : 1);

	// ---------- solving ----------

	function bladeSpeed(st) {
		if (st.scale === 'nondim') return { U: 1 };
		if (st.uin === 'rpm') {
			const N = num('N');
			const r = num('r');
			if (!(N > 0) || !(r > 0)) return { err: 'Speed and radius must be positive numbers.' };
			const rm = st.units === 'SI' ? r : r / IN_PER_M;
			const U = (2 * Math.PI * N / 60) * rm;
			return { U: st.units === 'SI' ? U : U * FT_PER_M };
		}
		const U = num('U');
		return U > 0 ? { U } : { err: 'U must be a positive number.' };
	}

	function triangle(cx, ct, U) {
		const wt = ct - U;
		return {
			cx, ct, wt, U,
			c: Math.hypot(cx, ct),
			w: Math.hypot(cx, wt),
			alpha: Math.atan2(ct, cx) / DEG,
			betaS: Math.atan2(wt, cx) / DEG,
		};
	}

	function solveStation(i, st, U) {
		const def = $('def-' + i).value;
		const q = DEFS[def];
		const a = num('a-' + i);
		const b = num('b-' + i);
		if (!isFinite(a) || !isFinite(b)) return { err: 'Enter both values.' };
		const angles = [q[0] === 'alpha' || q[0] === 'beta' ? a : 0, q[1] === 'alpha' || q[1] === 'beta' ? b : 0];
		if (angles.some((x) => !(Math.abs(x) < 90))) return { err: 'Angles must be between −90° and 90°.' };
		const bs = betaSign(st);
		const tan = (d) => Math.tan(d * DEG);
		let cx;
		let ct;
		switch (def) {
			case 'cx-alpha': cx = a; ct = a * tan(b); break;
			case 'cx-beta': cx = a; ct = U + a * tan(bs * b); break;
			case 'alpha-beta': {
				const d = tan(a) - tan(bs * b);
				if (!(d > 1e-9)) {
					return { err: 'These angles don’t close a triangle: tan α ' + (bs < 0 ? '+' : '−') + ' tan β must be positive.' };
				}
				cx = U / d;
				ct = cx * tan(a);
				break;
			}
			case 'cx-ct': cx = a; ct = b; break;
			case 'c-alpha':
				if (!(a > 0)) return { err: 'c must be positive.' };
				cx = a * Math.cos(b * DEG); ct = a * Math.sin(b * DEG);
				break;
			case 'w-beta':
				if (!(a > 0)) return { err: 'w must be positive.' };
				cx = a * Math.cos(bs * b * DEG); ct = U + a * Math.sin(bs * b * DEG);
				break;
			default: return { err: 'Choose what defines this triangle.' };
		}
		if (!(cx > 0)) return { err: st.mixed ? 'The meridional velocity cₘ must be positive.' : 'The axial velocity cₓ must be positive.' };
		return { tri: triangle(cx, ct, U) };
	}

	// Us = [U at rotor inlet, U at rotor exit] (equal unless mixed flow).
	function solveStage(st, Us) {
		const phi = num('phi');
		const psi = num('psi');
		const R = num('R');
		if (![phi, psi, R].every(isFinite)) return { err: 'Enter φ, ψ and R.' };
		if (!(phi > 0)) return { err: 'φ must be positive.' };
		const s = st.machine === 'turbine' ? -1 : 1;
		const [Ui, Ue] = Us;
		const Uref = Us[st.ref];
		const cx = phi * Uref;
		if (!st.mixed) {
			const U = Ui;
			return { tris: [triangle(cx, U * (1 - R - s * psi / 2), U), triangle(cx, U * (1 - R + s * psi / 2), U)] };
		}
		// Mixed flow with constant c_m. Euler: Ue c_θe − Ui c_θi = Δh₀ = s ψ Uref². Reaction (stage exit velocity =
		// rotor inlet velocity): c_θe² − c_θi² = 2 (1 − R) Δh₀. Eliminating c_θe leaves a quadratic in c_θi; take the
		// root that tends to the axial solution as the radius ratio → 1.
		const work = s * psi * Uref * Uref;
		const k = Ui / Ue;
		const D = work / Ue;
		const qa = k * k - 1;
		const qb = 2 * k * D;
		const qc = D * D - 2 * (1 - R) * work;
		let cti;
		if (Math.abs(qa) < 1e-9) cti = qb ? -qc / qb : Ui * (1 - R);
		else {
			const disc = qb * qb - 4 * qa * qc;
			if (disc < 0) {
				return { err: 'No triangles with constant cₘ give this ψ and R at this radius ratio: the change in radius already does part of the rotor’s work. Raise ψ or R.' };
			}
			const q = -(qb + (qb < 0 ? -1 : 1) * Math.sqrt(disc)) / 2;
			cti = q ? qc / q : 0;
		}
		return { tris: [triangle(cx, cti, Ui), triangle(cx, (work + Ui * cti) / Ue, Ue)] };
	}

	// Stage parameters of a rotor inlet (t1) and exit (t2) triangle. With U₁ = U₂ (axial) these are the usual
	// mean-line formulas; with U₁ ≠ U₂ (mixed flow) the work is U₂c_θ2 − U₁c_θ1 and the rotor's static enthalpy rise
	// gains the centrifugal term (U₂² − U₁²)/2.
	function stageParams(t1, t2, st) {
		const s = st.machine === 'turbine' ? -1 : 1;
		const Ui = t1.U;
		const Ue = t2.U;
		const Uref = st.machine === 'turbine' ? Ui : Ue;
		const dh = Ue * t2.ct - Ui * t1.ct; // Δh₀, positive for a compressor
		const hasWork = Math.abs(dh) > 1e-9 * Uref * Uref;
		const axial = Math.abs(Ue - Ui) <= 1e-12 * Uref;
		return {
			phi1: t1.cx / Uref,
			phi2: t2.cx / Uref,
			psi: s * dh / (Uref * Uref),
			R: hasWork ? (t1.w * t1.w - t2.w * t2.w + Ue * Ue - Ui * Ui) / (2 * dh) : NaN,
			// The reaction with constant c_x (c_m), as used by the φ, ψ, R input.
			Rconst: axial ? 1 - (t1.ct + t2.ct) / (2 * Ui) : hasWork ? 1 - (t2.ct * t2.ct - t1.ct * t1.ct) / (2 * dh) : NaN,
			work: s * dh,
			turning: Math.abs(t1.betaS - t2.betaS),
			deHaller: t2.w / t1.w,
		};
	}

	function compute(st) {
		const errs = {};
		const ub = bladeSpeed(st);
		if (ub.err) return { errs: { U: ub.err }, tris: [] };
		const U = ub.U;
		let Us = [U, U];
		if (st.mixed) {
			const rr = num('rr');
			if (!(rr > 0)) return { U, Us, tris: [], errs: { flow: 'The radius ratio must be a positive number.' } };
			Us = st.ref === 1 ? [U / rr, U] : [U, U * rr];
		}
		let tris = [];
		if (st.mode === 'composite' && st.define === 'stage') {
			const r = solveStage(st, Us);
			if (r.err) errs.stage = r.err;
			else tris = r.tris;
		} else {
			const n = st.mode === 'composite' ? 2 : 1;
			for (let i = 0; i < n; i++) {
				const r = solveStation(i, st, Us[i]);
				if (r.err) errs[i] = r.err;
				else tris[i] = r.tri;
			}
		}
		if (Object.keys(errs).length) return { U, Us, tris, errs };
		if (st.span !== 'hmt' || st.mixed) return { U, Us, tris, errs, sets: [{ name: null, k: 1, tris }] };
		const r = spanSets(tris, st);
		if (r.err) errs.span = r.err;
		return { U, Us, tris, errs, sets: r.sets };
	}

	// Triangles at the tip, mean and hub radii from the mean-radius triangles, with a mean radius halfway between
	// hub and tip. U scales with radius.
	//  Free vortex: r·c_θ constant and constant cₓ (uniform work, exact radial equilibrium).
	//  Forced vortex: c_θ ∝ r; cₓ from simple radial equilibrium, matched to the mean-radius value:
	//    inlet (uniform h₀):        cₓ² = cₓm² − 2 c_θm² (k² − 1)
	//    exit (h₀ rises as U Δc_θ): cₓ² = cₓm² + 2 [Um (c_θ2m − c_θ1m) − c_θ2m²] (k² − 1),   k = r / r_m
	function spanSets(tris, st) {
		const nu = num('htr');
		if (!(nu > 0 && nu < 1)) return { err: 'The hub/tip ratio must be between 0 and 1.' };
		const radii = [['Tip', 2 / (1 + nu)], ['Mean', 1], ['Hub', 2 * nu / (1 + nu)]];
		const sets = [];
		for (const [name, k] of radii) {
			const out = [];
			for (let i = 0; i < tris.length; i++) {
				const t = tris[i];
				let cx = t.cx;
				let ct = t.ct / k;
				if (st.vortex === 'forced') {
					ct = t.ct * k;
					const cx2 = i === 0
						? t.cx * t.cx - 2 * t.ct * t.ct * (k * k - 1)
						: t.cx * t.cx + 2 * (t.U * (t.ct - tris[0].ct) - t.ct * t.ct) * (k * k - 1);
					if (!(cx2 > 1e-12 * t.U * t.U)) {
						return { err: 'Forced vortex: the axial velocity falls to zero at the ' + name.toLowerCase() + ' (station ' + st.labels[i] + '). Raise the hub/tip ratio or reduce the swirl.' };
					}
					cx = Math.sqrt(cx2);
				}
				out.push(triangle(cx, ct, t.U * k));
			}
			sets.push({ name, k, tris: out });
		}
		return { sets };
	}

	// ---------- formatting ----------

	function fmt(x, n) {
		let s = x.toFixed(n);
		if (/^-0(\.0+)?$/.test(s)) s = s.slice(1);
		return s.replace('-', '−');
	}

	function esc(s) {
		return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
	}

	// Value for an input box: enough digits that switching inputs doesn't visibly move the triangle.
	function inputStr(v, q, st) {
		const n = VEL[q] ? (st.scale === 'dim' ? 2 : 4) : 2;
		return String(+v.toFixed(n));
	}

	function qValue(q, t, st) {
		switch (q) {
			case 'cx': return t.cx;
			case 'ct': return t.ct;
			case 'c': return t.c;
			case 'w': return t.w;
			case 'alpha': return t.alpha;
			case 'beta': return betaSign(st) * t.betaS;
		}
		return NaN;
	}

	function qLabel(q, label, st) {
		const L = esc(label);
		const sub = (s) => '<sub>' + s + '</sub>';
		let h = {
			cx: '<i>c</i>' + sub((st.mixed ? 'm' : 'x') + L),
			ct: '<i>c</i>' + sub('θ' + L),
			c: '<i>c</i>' + sub(L),
			w: '<i>w</i>' + sub(L),
			alpha: '<i>α</i>' + sub(L),
			beta: '<i>β</i>' + sub(L),
		}[q];
		if (VEL[q] && st.scale === 'nondim') h += ' / <i>U</i>' + (st.mixed ? sub(esc(st.labels[st.ref])) : '');
		return h;
	}

	// ---------- updating the controls ----------

	function updateControls(st) {
		const comp = st.mode === 'composite';
		const flags = {
			composite: comp,
			dim: st.scale === 'dim',
			stage: comp && st.define === 'stage',
			station0: !comp || st.define === 'stations',
			station1: comp && st.define === 'stations',
			udirect: st.uin === 'direct',
			urpm: st.uin === 'rpm',
			span: st.span === 'hmt' && !st.mixed,
			mixed: st.mixed,
			axialpath: !st.mixed, // hub, mean & tip is for axial machines only
		};
		const lab = st.labels.map(esc);
		const refAt = ' at ' + (st.ref ? 'exit' : 'inlet');
		$('lU').innerHTML = flags.span ? '<i>U</i> at mean' : st.mixed ? '<i>U</i><sub>' + lab[st.ref] + '</sub>' + refAt : '<i>U</i>';
		$('lr').innerHTML = st.mixed ? '<i>r</i><sub>' + lab[st.ref] + '</sub>' + refAt : 'Mean radius';
		$('urr').innerHTML = '<i>r</i><sub>' + lab[1] + '</sub> / <i>r</i><sub>' + lab[0] + '</sub>';
		$('mixed-note').innerHTML = 'Rotor exit radius over inlet radius, so <i>U</i><sub>' + lab[1] + '</sub> = <i>U</i><sub>' + lab[0] +
			'</sub> <i>r</i><sub>' + lab[1] + '</sub> / <i>r</i><sub>' + lab[0] + '</sub>. φ, ψ' + (st.scale === 'nondim' ? ' and the velocities' : '') +
			' are based on <i>U</i><sub>' + lab[st.ref] + '</sub>, the blade speed at rotor ' + (st.ref ? 'exit' : 'inlet') + '.';
		$('layout').options[0].textContent = st.mixed ? 'Side by side' : 'Common base (U)';
		root.querySelectorAll('select[id^="vt-def-"] option').forEach((o) => {
			o.textContent = o.textContent.replace(/c[ₓₘ]/g, st.mixed ? 'cₘ' : 'cₓ');
		});
		root.querySelectorAll('[data-show]').forEach((el) => {
			el.hidden = !el.dataset.show.split(' ').every((f) => flags[f]);
		});
		root.querySelectorAll('[data-unit]').forEach((el) => {
			el.textContent = UNITS[st.units][el.dataset.unit];
		});
		$('title-0').textContent = comp ? 'Rotor inlet · ' + st.labels[0] : 'Velocity triangle';
		$('title-1').textContent = 'Rotor exit · ' + st.labels[1];
		for (let i = 0; i < 2; i++) {
			DEFS[$('def-' + i).value].forEach((q, j) => {
				const k = j ? 'b' : 'a';
				$('l' + k + '-' + i).innerHTML = qLabel(q, st.labels[i], st);
				$('u' + k + '-' + i).textContent = VEL[q] ? (st.scale === 'dim' ? UNITS[st.units].vel : '') : '°';
				$(k + '-' + i).step = VEL[q] ? (st.scale === 'dim' ? '1' : '0.01') : '0.5';
			});
		}
	}

	function fillStation(i, t, st) {
		DEFS[$('def-' + i).value].forEach((q, j) => {
			$((j ? 'b-' : 'a-') + i).value = inputStr(qValue(q, t, st), q, st);
		});
	}

	function fillStage(tris, st) {
		const p = stageParams(tris[0], tris[1], st);
		$('phi').value = String(+((p.phi1 + p.phi2) / 2).toFixed(4));
		$('psi').value = String(+p.psi.toFixed(4));
		if (isFinite(p.Rconst)) $('R').value = String(+p.Rconst.toFixed(4));
	}

	// Multiply the velocity inputs of both stations by k (unit or scale change).
	function scaleVelInputs(k, st) {
		for (let i = 0; i < 2; i++) {
			DEFS[$('def-' + i).value].forEach((q, j) => {
				const inp = $((j ? 'b-' : 'a-') + i);
				const v = Number(inp.value);
				if (VEL[q] && inp.value.trim() !== '' && isFinite(v)) inp.value = inputStr(v * k, q, st);
			});
		}
	}

	function onScaleChange(st) {
		const ub = bladeSpeed(Object.assign({}, st, { scale: 'dim' }));
		if (!ub.err) scaleVelInputs(st.scale === 'dim' ? ub.U : 1 / ub.U, st);
	}

	function onUnitsChange(st) {
		const toUS = st.units === 'US';
		const k = toUS ? FT_PER_M : 1 / FT_PER_M;
		const U = num('U');
		const r = num('r');
		if (isFinite(U)) $('U').value = String(+(U * k).toFixed(2));
		if (isFinite(r)) $('r').value = String(+(r * (toUS ? IN_PER_M : 1 / IN_PER_M)).toFixed(toUS ? 3 : 4));
		if (st.scale === 'dim') scaleVelInputs(k, st);
	}

	// Switching how U is set keeps the same U: direct takes the speed-and-radius value, and speed-and-radius
	// keeps N and back-calculates the radius.
	function onBladeInputChange(st) {
		if (st.uin === 'direct') {
			const ub = bladeSpeed(Object.assign({}, st, { scale: 'dim', uin: 'rpm' }));
			if (!ub.err) $('U').value = String(+ub.U.toFixed(2));
		} else {
			const ub = bladeSpeed(Object.assign({}, st, { scale: 'dim', uin: 'direct' }));
			const N = num('N');
			if (!ub.err && N > 0) {
				const rm = (st.units === 'SI' ? ub.U : ub.U / FT_PER_M) / (2 * Math.PI * N / 60);
				$('r').value = String(+(st.units === 'SI' ? rm : rm * IN_PER_M).toFixed(st.units === 'SI' ? 4 : 3));
			}
		}
	}

	// Switching the sign convention keeps the same triangle, so every β input changes sign.
	function onConventionChange() {
		for (let i = 0; i < 2; i++) {
			DEFS[$('def-' + i).value].forEach((q, j) => {
				const inp = $((j ? 'b-' : 'a-') + i);
				if (q === 'beta' && inp.value.trim() !== '' && isFinite(Number(inp.value))) inp.value = String(-Number(inp.value));
			});
		}
	}

	function onMachineChange(machine) {
		const a = $('lab-0');
		const b = $('lab-1');
		if (machine === 'turbine' && a.value === '1' && b.value === '2') { a.value = '2'; b.value = '3'; }
		if (machine === 'compressor' && a.value === '2' && b.value === '3') { a.value = '1'; b.value = '2'; }
	}

	function applyExample(key) {
		const ex = EXAMPLES[key];
		if (!ex) return;
		if (ex.single) {
			setRadio('mode', 'single');
			$('def-0').value = 'alpha-beta';
			$('a-0').value = '0';
			$('b-0').value = $('conv').value === 'dixon' ? '60' : '-60';
			$('lab-0').value = '1';
			$('lab-1').value = '2';
			return;
		}
		setRadio('mode', 'composite');
		setRadio('machine', ex.machine);
		const labels = ex.machine === 'turbine' ? ['2', '3'] : ['1', '2'];
		$('lab-0').value = labels[0];
		$('lab-1').value = labels[1];
		if (ex.stations) {
			// Mixed flow, each triangle typed in. Velocities are fractions of the reference U.
			setRadio('flow', 'mixed');
			$('rr').value = ex.rr;
			$('define').value = 'stations';
			const st = state();
			const ub = st.scale === 'dim' ? bladeSpeed(st) : { U: 1 };
			const k = ub.err ? 1 : ub.U;
			const val = (q, x) => String(+(VEL[q] ? x * k : q === 'beta' && st.conv !== 'dixon' ? -x : x).toFixed(VEL[q] && st.scale === 'dim' ? 2 : 4));
			ex.stations.forEach(([def, a, b], i) => {
				$('def-' + i).value = def;
				$('a-' + i).value = val(DEFS[def][0], a);
				$('b-' + i).value = val(DEFS[def][1], b);
			});
			return;
		}
		setRadio('flow', 'axial');
		$('define').value = 'stage';
		$('phi').value = ex.phi;
		$('psi').value = ex.psi;
		$('R').value = ex.R;
		if (ex.span) {
			setRadio('span', 'hmt');
			$('htr').value = '0.6';
			$('vortex').value = 'free';
		}
	}

	// ---------- SVG helpers ----------

	const SVGNS = 'http://www.w3.org/2000/svg';

	function el(tag, attrs, parent) {
		const n = document.createElementNS(SVGNS, tag);
		for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
		if (parent) parent.appendChild(n);
		return n;
	}

	const r1 = (x) => Math.round(x * 10) / 10;

	// Text made of [string, style] parts, style 'i' (italic), 'sub' (subscript) or '' (upright).
	// (x, y) is the vertical middle of the text; white halo so it reads over lines.
	function mtext(parent, x, y, parts, o) {
		o = o || {};
		const fs = o.size || 16;
		const t = el('text', {
			x: r1(x), y: r1(y + fs * 0.35), 'font-size': fs, 'font-family': FONT, fill: o.color || INK,
			'text-anchor': o.anchor || 'middle', 'font-weight': o.weight,
			stroke: '#fff', 'stroke-width': 4, 'stroke-linejoin': 'round', 'paint-order': 'stroke',
			transform: o.rotate ? 'rotate(' + o.rotate + ' ' + r1(x) + ' ' + r1(y) + ')' : undefined,
		}, parent);
		let down = false;
		parts.forEach(([s, style]) => {
			if (!s) return;
			const sp = el('tspan', {}, t);
			sp.textContent = s;
			if (style === 'sub') {
				sp.setAttribute('font-size', r1(fs * 0.72));
				if (!down) { sp.setAttribute('dy', r1(fs * 0.3)); down = true; }
			} else {
				if (down) { sp.setAttribute('dy', r1(-fs * 0.3)); down = false; }
				if (style === 'i') sp.setAttribute('font-style', 'italic');
				if (style === 'b') { sp.setAttribute('font-weight', 700); sp.setAttribute('fill', INK); }
			}
		});
		return t;
	}

	function arrow(g, a, b, color, width, dash) {
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const len = Math.hypot(dx, dy);
		if (len < 2) return;
		const ux = dx / len;
		const uy = dy / len;
		const ah = Math.min(13, len * 0.4);
		const aw = ah * 0.38;
		el('line', {
			x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0] - ux * ah * 0.7), y2: r1(b[1] - uy * ah * 0.7),
			stroke: color, 'stroke-width': width, 'stroke-linecap': dash ? 'butt' : 'round', 'stroke-dasharray': dash,
		}, g);
		el('path', { d: head(b, ux, uy, ah, aw), fill: color }, g);
	}

	function head(tip, ux, uy, ah, aw) {
		const bx = tip[0] - ux * ah;
		const by = tip[1] - uy * ah;
		return 'M' + r1(tip[0]) + ',' + r1(tip[1]) + 'L' + r1(bx - uy * aw) + ',' + r1(by + ux * aw) + 'L' + r1(bx + uy * aw) + ',' + r1(by - ux * aw) + 'Z';
	}

	// The blade-speed vector, with its arrowhead in the middle like the textbook figures.
	function midArrow(g, a, b, color, width) {
		if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 2) return;
		el('line', { x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0]), y2: r1(b[1]), stroke: color, 'stroke-width': width, 'stroke-linecap': 'round' }, g);
		midHead(g, a, b, color);
	}

	function midHead(g, a, b, color) {
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const len = Math.hypot(dx, dy);
		if (len < 2) return;
		const ux = dx / len;
		const uy = dy / len;
		const ah = Math.min(15, len * 0.3);
		const tip = [(a[0] + b[0]) / 2 + ux * ah / 2, (a[1] + b[1]) / 2 + uy * ah / 2];
		el('path', { d: head(tip, ux, uy, ah, ah * 0.4), fill: color }, g);
	}

	// Dimension line from a to b (px) with end ticks; label centred beside it (left of a vertical one, or right if `right`).
	function dimension(g, a, b, parts, color, vertical, right) {
		const t = 5;
		const d = vertical
			? 'M' + r1(a[0] - t) + ',' + r1(a[1]) + 'h' + 2 * t + 'M' + r1(b[0] - t) + ',' + r1(b[1]) + 'h' + 2 * t
			: 'M' + r1(a[0]) + ',' + r1(a[1] - t) + 'v' + 2 * t + 'M' + r1(b[0]) + ',' + r1(b[1] - t) + 'v' + 2 * t;
		const path = el('path', { d: d + 'M' + r1(a[0]) + ',' + r1(a[1]) + 'L' + r1(b[0]) + ',' + r1(b[1]), stroke: color, 'stroke-width': 1.3, fill: 'none' }, g);
		const mx = (a[0] + b[0]) / 2;
		const my = (a[1] + b[1]) / 2;
		const text = vertical
			? mtext(g, mx + (right ? 11 : -11), my, parts, { size: 14, color, rotate: -90 })
			: mtext(g, mx, my - 12, parts, { size: 14, color });
		return { path, text };
	}

	function extension(g, a, b) {
		el('line', { x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0]), y2: r1(b[1]), stroke: FAINT, 'stroke-width': 1, 'stroke-dasharray': '2 3' }, g);
	}

	function niceStep(raw) {
		const p = Math.pow(10, Math.floor(Math.log10(raw)));
		const n = raw / p;
		return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p;
	}

	// ---------- drawing ----------

	// Does segment a–b cross rectangle r = [x, y, w, h]? (Liang–Barsky clipping)
	function segHitsRect(a, b, r) {
		let t0 = 0;
		let t1 = 1;
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const p = [-dx, dx, -dy, dy];
		const q = [a[0] - r[0], r[0] + r[2] - a[0], a[1] - r[1], r[1] + r[3] - a[1]];
		for (let k = 0; k < 4; k++) {
			if (p[k] === 0) {
				if (q[k] < 0) return false;
			} else {
				const t = q[k] / p[k];
				if (p[k] < 0) {
					if (t > t1) return false;
					if (t > t0) t0 = t;
				} else {
					if (t < t0) return false;
					if (t < t1) t1 = t;
				}
			}
		}
		return true;
	}

	const rectsOverlap = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];

	// sets: one { name, k (= r / r_m), tris } per radius, top to bottom (tip, mean, hub), or a single mean-line set.
	// Every set is drawn as its own panel at one common scale, so U visibly grows from hub to tip.
	function draw(sets, st) {
		while (svg.firstChild) svg.removeChild(svg.firstChild);

		const span = sets.length > 1;
		const comp = sets[0].tris.length === 2;
		const layout = comp ? st.layout : 'base';
		const L = st.labels;
		const dim = st.scale === 'dim';
		const { angles, values, dims, grid } = st.show;
		const unit = UNITS[st.units].vel;
		const mixed = st.mixed;
		const side = mixed && layout === 'base'; // mixed flow: U₁ ≠ U₂, so each triangle stands on its own base
		// Non-dimensional values are fractions of U (of the mean-radius U when several radii are shown, of the
		// reference U in mixed flow).
		const uRef = span ? [['U', 'i'], ['m', 'sub']] : mixed ? [['U', 'i'], [L[st.ref], 'sub']] : [['U', 'i']];
		// "= 150.0 m/s" or "= 0.500 U" after a symbol, when values are shown
		const valParts = (v) => (!values ? [] : dim ? [[' = ' + fmt(v, 1) + ' ' + unit, '']] : [[' = ' + fmt(v, 3) + ' ', '']].concat(uRef));
		// Treat cₓ as equal within 0.1% (typed angles are rounded, so a "constant cₓ" stage can differ in the 4th digit).
		const sameCx = (tris) => tris.length === 2 && Math.abs(tris[0].cx - tris[1].cx) <= 1e-3 * Math.max(tris[0].cx, tris[1].cx);

		// Apex A, tip of c (C) and tip of w (W) of each triangle, in velocity units.
		const geo = sets.map((set) => set.tris.map((t) => (layout === 'base'
			? { A: [t.U - t.ct, -t.cx], C: [t.U, 0], W: [0, 0] }
			: { A: [0, 0], C: [t.ct, t.cx], W: [t.wt, t.cx] })));
		const yr = geo.map((G) => {
			const ys = G.flatMap((g) => [g.A[1], g.C[1], g.W[1]]);
			return [Math.min(...ys), Math.max(...ys)];
		});
		const nCx = !dims ? 0 : side ? 1 : comp && sets.some((set) => !sameCx(set.tris)) ? 2 : 1;

		// Canvas width follows the space on the page (so text stays readable on phones); margins leave room for labels.
		const W = Math.round(Math.max(560, Math.min(960, fig.clientWidth || 960)));
		const m = {
			l: 48 + nCx * 34 + (values ? 24 : 0),
			r: 48 + (values ? 40 : 0) + (side && dims ? 34 : 0),
			t: 28 + (dims && layout === 'base' ? (comp && !side ? 42 : 66) : 0),
			b: 46 + (layout === 'apex' ? 22 : 0) + (dims && layout === 'apex' && comp ? (mixed ? 72 : 44) : 0),
		};
		const dhs = yr.map(([a, b]) => Math.max(b - a, 1e-9));
		const dhSum = dhs.reduce((a, b) => a + b, 0);
		const aw = W - m.l - m.r;
		const sMaxH = (span ? 600 : 620 - m.t - m.b) / dhSum;
		let s;
		if (side) {
			// Scale both triangles to fit with a fixed gap (px) between them for their labels, then move the exit
			// triangle to the right of the inlet one.
			const xr = (g) => [Math.min(g.A[0], g.C[0], g.W[0]), Math.max(g.A[0], g.C[0], g.W[0])];
			const [e0, e1] = [xr(geo[0][0]), xr(geo[0][1])];
			const gap = W * (values ? 0.16 : 0.12);
			s = Math.min((aw - gap) / Math.max(e0[1] - e0[0] + e1[1] - e1[0], 1e-9), sMaxH);
			const shift = e0[1] - e1[0] + gap / s;
			const g1 = geo[0][1];
			['A', 'C', 'W'].forEach((k) => { g1[k] = [g1[k][0] + shift, g1[k][1]]; });
		}
		const xs = geo.flat().flatMap((g) => [g.A[0], g.C[0], g.W[0]]);
		const x0 = Math.min(...xs);
		const x1 = Math.max(...xs);
		const dw = Math.max(x1 - x0, 1e-9);
		if (!side) s = Math.min(aw / dw, sMaxH);
		const ox = m.l + (aw - dw * s) / 2 - x0 * s;

		// Draw first, then stack the panels and fit the view box to what was actually drawn (labels included).
		svg.setAttribute('viewBox', '0 0 ' + W + ' 400');
		const bg = el('rect', { fill: '#fff' }, svg);
		const gGrid = el('g', { stroke: GRID, 'stroke-width': 1 }, svg);
		const gAll = el('g', {}, svg);

		const panels = sets.map((set, k) => {
			const g = el('g', {}, gAll);
			const oy = -yr[k][0] * s;
			drawPanel(g, set.tris, geo[k], oy);
			return { g, oy, ty: 0, bb: g.getBBox() };
		});

		if (span) {
			const left = Math.min(...panels.map((p) => p.bb.x));
			let y = 0;
			panels.forEach((p, k) => {
				p.top = y;
				mtext(gAll, left, y + 8, [[sets[k].name, 'b'], ['    r / r', ''], ['m', 'sub'], [' = ' + fmt(sets[k].k, 3), '']], { size: 14, color: MUTED, anchor: 'start' });
				y += 30;
				p.ty = y - p.bb.y;
				p.g.setAttribute('transform', 'translate(0 ' + r1(p.ty) + ')');
				y += p.bb.height;
				p.bottom = y;
				y += 44;
			});
		}
		fitView();

		// One radius: vectors, arcs, labels and dimensions, with the panel's top at y = 0.
		function drawPanel(g, tris, G, oy) {
			const P = (p) => [ox + p[0] * s, oy + p[1] * s];
			const PX = G.map((q) => ({ A: P(q.A), C: P(q.C), W: P(q.W) }));
			const U = tris[0].U;
			const gMain = el('g', {}, g);
			const gRef = el('g', {}, gMain);
			const gVec = el('g', {}, gMain);
			const gTxt = el('g', {}, gMain);
			const gDim = el('g', {}, g);

			// Labels are placed where they cross the fewest lines and other labels.
			const obstacles = []; // { a, b, w }: a line segment and the penalty for a label crossing it
			const placed = []; // boxes of labels already placed
			const block = (a, b, w) => obstacles.push({ a, b, w });

			// Vectors: relative (dashed) and absolute (solid), both from the apex.
			PX.forEach((p, i) => {
				arrow(gVec, p.A, p.W, COLORS[i], 2.5, '9 6');
				arrow(gVec, p.A, p.C, COLORS[i], 2.75);
				block(p.A, p.W, 30);
				block(p.A, p.C, 30);
			});

			// Blade speed: one shared base, or one per triangle when they share the apex (or differ, in mixed flow).
			const bases = layout === 'base' && !mixed ? [[PX[0].W, PX[0].C]] : PX.map((p) => [p.W, p.C]);
			if (mixed) {
				// U₁ and U₂ differ: each gets its own name, and in the shared-apex layout its station colour. The longer
				// one is drawn first so a shorter one on the same line (equal c_m) stays visible on top of it, and both
				// arrowheads go on top of both lines.
				const uCol = (i) => (side ? INK : COLORS[i]);
				const len = (i) => Math.abs(bases[i][1][0] - bases[i][0][0]);
				const order = [0, 1].sort((i, j) => len(j) - len(i));
				order.forEach((i) => {
					const [a, b] = bases[i];
					if (Math.hypot(b[0] - a[0], b[1] - a[1]) >= 2) {
						el('line', { x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0]), y2: r1(b[1]), stroke: uCol(i), 'stroke-width': 2.75, 'stroke-linecap': 'round' }, gVec);
					}
					block(a, b, 30);
				});
				order.forEach((i) => midHead(gVec, bases[i][0], bases[i][1], uCol(i)));
				// In non-dimensional mode the reference U is 1 by definition, so only the other one gets a value.
				order.forEach((i) => placeLabel([['U', 'i'], [L[i], 'sub']].concat(dim || i !== st.ref ? valParts(tris[i].U) : []),
					{ size: 16, weight: 600, color: uCol(i) }, baseSpots(bases[i][0], bases[i][1])));
			} else {
				bases.forEach(([a, b]) => {
					midArrow(gVec, a, b, INK, 2.75);
					block(a, b, 30);
				});
				const uParts = [['U', 'i']].concat(dim || span ? valParts(U) : []);
				const uSpots = layout === 'apex' && sameCx(tris)
					? [[(Math.min(PX[0].W[0], PX[1].W[0]) + Math.max(PX[0].C[0], PX[1].C[0])) / 2, PX[0].C[1]]]
					: bases.map(([a, b]) => [(a[0] + b[0]) / 2, Math.max(a[1], b[1])]);
				uSpots.forEach(([x, y]) => {
					const bb = mtext(gTxt, x, y + 22, uParts, { size: 16, weight: 600 }).getBBox();
					placed.push([bb.x, bb.y, bb.width, bb.height]);
				});
			}

			// Axial reference line at each apex and the α, β arcs (separate radii per triangle when they share the apex).
			const marks = [];
			if (angles) {
				tris.forEach((t, i) => {
					const p = PX[i];
					const [ra, rb] = layout === 'apex' && comp ? [[34, 52], [70, 88]][i] : [36, 56];
					const rA = Math.min(ra, Math.hypot(p.C[0] - p.A[0], p.C[1] - p.A[1]) * 0.7);
					const rB = Math.min(rb, Math.hypot(p.W[0] - p.A[0], p.W[1] - p.A[1]) * 0.7);
					const ref = [p.A[0], p.A[1] + Math.max(rA, rB) + 16];
					el('line', { x1: r1(p.A[0]), y1: r1(p.A[1]), x2: r1(ref[0]), y2: r1(ref[1]), stroke: FAINT, 'stroke-width': 1.5, 'stroke-dasharray': '5 4' }, gRef);
					block(p.A, ref, 4);
					arc(p.A, t.alpha, rA, COLORS[i]);
					arc(p.A, t.betaS, rB, COLORS[i]);
					marks.push(
						{ A: p.A, ang: t.alpha, r: rA, col: COLORS[i], parts: [['α', 'i'], [L[i], 'sub']].concat(values ? [[' = ' + fmt(t.alpha, 1) + '°', '']] : []) },
						{ A: p.A, ang: t.betaS, r: rB, col: COLORS[i], parts: [['β', 'i'], [L[i], 'sub']].concat(values ? [[' = ' + fmt(betaSign(st) * t.betaS, 1) + '°', '']] : []) }
					);
				});
			}
			marks.forEach((k) => placeLabel(k.parts, { size: 14, color: k.col }, arcSpots(k.A, 90 - k.ang / 2, k.r)));

			// Vector names beside each vector, preferably on the outside of the triangle.
			PX.forEach((p, i) => {
				const o = { size: 17, color: COLORS[i], weight: 600 };
				placeLabel([['c', 'i'], [L[i], 'sub']], o, vectorSpots(p.A, p.C, p.W, 0.55));
				placeLabel([['w', 'i'], [L[i], 'sub']], o, vectorSpots(p.A, p.W, p.C, 0.45));
			});

			if (dims) drawDimensions(gMain.getBBox());

			// Arc from the axial direction (straight down) to a vector at signed angle `ang` (degrees, positive along U).
			function arc(A, ang, r, col) {
				if (Math.abs(ang) < 0.5 || r <= 4) return;
				const at = (a) => [A[0] + r * Math.cos((90 - a) * DEG), A[1] + r * Math.sin((90 - a) * DEG)];
				const p1 = at(ang);
				el('path', {
					d: 'M' + r1(A[0]) + ',' + r1(A[1] + r) + 'A' + r1(r) + ',' + r1(r) + ' 0 0 ' + (ang < 0 ? 1 : 0) + ' ' + r1(p1[0]) + ',' + r1(p1[1]),
					fill: 'none', stroke: col, 'stroke-width': 1.5,
				}, gRef);
				for (let k = 0; k < 6; k++) block(at(ang * k / 6), at(ang * (k + 1) / 6), 4);
			}

			// Puts a label at the best of the candidate centres from spots(width, height): fewest lines and labels
			// crossed, then the smallest built-in penalty (how far from its ideal spot).
			function placeLabel(parts, o, spots) {
				const t = mtext(gTxt, 0, 0, parts, o);
				const bb = t.getBBox();
				let best = null;
				spots(bb.width, bb.height).forEach((c) => {
					const r = [c.x + bb.x - 2, c.y + bb.y - 2, bb.width + 4, bb.height + 4];
					let score = c.pen;
					obstacles.forEach((ob) => { if (segHitsRect(ob.a, ob.b, r)) score += ob.w; });
					placed.forEach((q) => { if (rectsOverlap(q, r)) score += 40; });
					if (!best || score < best.score) best = { score, c, r };
				});
				t.setAttribute('transform', 'translate(' + r1(best.c.x) + ' ' + r1(best.c.y) + ')');
				placed.push(best.r);
			}

			// Dimension lines go outside B, the box around the triangles and their labels.
			function drawDimensions(B) {
				const xm = mixed ? 'm' : 'x';
				if (side) {
					// Mixed flow, side by side: each triangle gets its own c_m (on its outer side) and swirl dimensions.
					PX.forEach((p, i) => {
						const right = i === 1;
						const x = right ? B.x + B.width + 16 : B.x - 16;
						const foot = right ? p.C : p.W; // outer end of the base
						const e = right ? 4 : -4;
						extension(gDim, p.A, [x + e, p.A[1]]);
						extension(gDim, foot, [x + e, foot[1]]);
						dimension(gDim, [x, p.A[1]], [x, foot[1]], [['c', 'i'], ['m' + L[i], 'sub']].concat(valParts(tris[i].cx)), COLORS[i], true, right);
						swirlDims(i, B);
					});
					return;
				}

				// Axial (meridional) velocity: one dimension if both triangles have the same value, otherwise one each.
				const cxList = comp && !sameCx(tris) ? [0, 1] : [0];
				cxList.forEach((i, k) => {
					const p = PX[i];
					const x = B.x - 16 - 34 * k;
					const col = cxList.length > 1 ? COLORS[i] : MUTED;
					const parts = [['c', 'i'], [xm + (cxList.length > 1 || !comp ? L[i] : ''), 'sub']].concat(valParts(tris[i].cx));
					extension(gDim, p.A, [x - 4, p.A[1]]);
					extension(gDim, p.W, [x - 4, p.W[1]]); // the w tip is the left end of the base
					dimension(gDim, [x, p.A[1]], [x, p.W[1]], parts, col, true);
				});

				if (comp && mixed) {
					// Shared apex, mixed flow: the swirl of each absolute velocity, measured from the apex, below the
					// figure (the work is U c_θ at exit minus U c_θ at inlet, so Δc_θ alone isn't the work).
					const A = PX[0].A;
					let y = B.y + B.height + 22;
					let yLast = null;
					[0, 1].forEach((i) => {
						const t = tris[i];
						const C = PX[i].C;
						if (Math.abs(t.ct) * s < 3) return;
						extension(gDim, C, [C[0], y + 4]);
						dimension(gDim, [Math.min(A[0], C[0]), y], [Math.max(A[0], C[0]), y], [['c', 'i'], ['θ' + L[i], 'sub']].concat(valParts(Math.abs(t.ct))), COLORS[i], false);
						yLast = y;
						y += 34;
					});
					if (yLast !== null) extension(gDim, A, [A[0], yLast + 4]);
					return;
				}

				if (comp) {
					// Change in swirl between the two triangles: between the apexes, or between the c tips.
					const dct = Math.abs(tris[1].ct - tris[0].ct);
					if (dct * s < 3) return;
					const parts = [['Δc', 'i'], ['θ', 'sub']].concat(valParts(dct));
					const a = layout === 'base' ? PX[0].A : PX[0].C;
					const b = layout === 'base' ? PX[1].A : PX[1].C;
					const y = layout === 'base' ? Math.min(a[1] - 24, b[1] - 24, B.y - 14) : B.y + B.height + 22;
					const e = layout === 'base' ? -4 : 4;
					extension(gDim, a, [a[0], y + e]);
					extension(gDim, b, [b[0], y + e]);
					dimension(gDim, [Math.min(a[0], b[0]), y], [Math.max(a[0], b[0]), y], parts, MUTED, false);
					return;
				}

				swirlDims(0, B);
			}

			// Swirl components of c and w for triangle i, above its apex (single triangle, or mixed flow side by side).
			function swirlDims(i, B) {
				const t = tris[i];
				const { A, C } = PX[i];
				const Wt = PX[i].W;
				const ya = Math.min(A[1] - 24, B.y - 12);
				let yb = t.ct >= 0 && t.ct <= t.U ? ya : ya - 28; // second row when the two spans overlap
				const span = (P, y, name, v) => (Math.abs(v) * s < 3 ? null
					: dimension(gDim, [Math.min(A[0], P[0]), y], [Math.max(A[0], P[0]), y], [[name, 'i'], ['θ' + L[i], 'sub']].concat(valParts(Math.abs(v))), COLORS[i], false));
				const dc = span(C, ya, 'c', t.ct);
				let dw = span(Wt, yb, 'w', t.wt);
				// ...or when their labels collide (a short span can have a label wider than itself).
				const box = (n) => { const b = n.getBBox(); return [b.x, b.y, b.width, b.height]; };
				if (dc && dw && yb === ya && rectsOverlap(box(dc.text), box(dw.text))) {
					dw.path.remove();
					dw.text.remove();
					yb = ya - 28;
					dw = span(Wt, yb, 'w', t.wt);
				}
				extension(gDim, A, [A[0], Math.min(ya, yb) - 4]);
				extension(gDim, C, [C[0], ya - 4]);
				extension(gDim, Wt, [Wt[0], yb - 4]);
			}
		}

		// Candidate centres around an arc of radius r whose middle points at screen angle midDeg.
		function arcSpots(A, midDeg, r) {
			return (w, h) => {
				const out = [];
				for (let d = -80; d <= 80; d += 5) {
					const ux = Math.cos((midDeg + d) * DEG);
					const uy = Math.sin((midDeg + d) * DEG);
					const ext = Math.abs(ux) * w / 2 + Math.abs(uy) * h / 2;
					[4, 14, 26, 40, 56].forEach((gap) => {
						out.push({ x: A[0] + (r + gap + ext) * ux, y: A[1] + (r + gap + ext) * uy, pen: Math.abs(d) * 0.06 + gap * 0.1 });
					});
				}
				return out;
			};
		}

		// Candidate centres below a blade-speed vector a→b, nearest its middle first.
		function baseSpots(a, b) {
			return () => {
				const out = [];
				const y = Math.max(a[1], b[1]);
				[0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].forEach((f) => {
					[22, 42, 62].forEach((off) => {
						out.push({ x: a[0] + (b[0] - a[0]) * f, y: y + off, pen: Math.abs(f - 0.5) * 8 + (off - 22) * 0.3 });
					});
				});
				return out;
			};
		}

		// Candidate centres beside the vector a→b, ideally at fraction f along it, on the side away from `other`.
		function vectorSpots(a, b, other, f) {
			return (w, h) => {
				const dx = b[0] - a[0];
				const dy = b[1] - a[1];
				const len = Math.hypot(dx, dy) || 1;
				let nx = -dy / len;
				let ny = dx / len;
				if (nx * (other[0] - a[0]) + ny * (other[1] - a[1]) > 0) { nx = -nx; ny = -ny; }
				const ext = Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2;
				const out = [];
				for (let k = 0; k <= 10; k++) {
					const g = 0.25 + k * 0.05;
					[1, -1].forEach((side) => {
						[6, 18].forEach((off) => {
							out.push({
								x: a[0] + dx * g + side * nx * (off + ext),
								y: a[1] + dy * g + side * ny * (off + ext),
								pen: Math.abs(g - f) * 12 + (off - 6) * 0.25 + (side < 0 ? 3 : 0),
							});
						});
					});
				}
				return out;
			};
		}

		// View box = everything drawn plus padding, never narrower than W (so text stays at its intended size).
		// Then dividers between radii and the optional grid, which runs through each panel's own origin.
		function fitView() {
			const F = gAll.getBBox();
			const pad = 18;
			let vx = F.x - pad;
			let vy = F.y - pad;
			let vw = F.width + 2 * pad;
			let vh = F.height + 2 * pad;
			if (vw < W) { vx -= (W - vw) / 2; vw = W; }
			if (vh < 240) { vy -= (240 - vh) / 2; vh = 240; }
			vx = Math.floor(vx); vy = Math.floor(vy); vw = Math.ceil(vw); vh = Math.ceil(vh);
			svg.setAttribute('viewBox', [vx, vy, vw, vh].join(' '));
			svg.setAttribute('width', vw);
			svg.setAttribute('height', vh);
			bg.setAttribute('x', vx); bg.setAttribute('y', vy); bg.setAttribute('width', vw); bg.setAttribute('height', vh);

			panels.forEach((p, k) => {
				p.y0 = k === 0 ? vy : (panels[k - 1].bottom + p.top) / 2;
				p.y1 = k === panels.length - 1 ? vy + vh : (p.bottom + panels[k + 1].top) / 2;
				if (k > 0) el('line', { x1: vx, y1: r1(p.y0), x2: vx + vw, y2: r1(p.y0), stroke: '#d4d4d8', 'stroke-width': 1 }, gGrid);
			});
			if (!grid) return;
			// Grid lines every `step` velocity units, through the left end of U.
			const step = niceStep(Math.max(dw, ...dhs) / 8);
			const px = step * s;
			panels.forEach((p) => {
				const oy = p.oy + p.ty;
				for (let k = Math.ceil((vx - ox) / px); ox + k * px <= vx + vw; k++) {
					el('line', { x1: r1(ox + k * px), y1: r1(p.y0), x2: r1(ox + k * px), y2: r1(p.y1) }, gGrid);
				}
				for (let k = Math.ceil((p.y0 - oy) / px); oy + k * px <= p.y1; k++) {
					el('line', { x1: vx, y1: r1(oy + k * px), x2: vx + vw, y2: r1(oy + k * px) }, gGrid);
				}
			});
			const stepTxt = String(+step.toPrecision(3));
			mtext(svg, vx + vw - 12, vy + vh - 12, dim ? [['grid = ' + stepTxt + ' ' + unit, '']] : [['grid = ' + stepTxt + ' ', '']].concat(uRef), { size: 12, color: MUTED, anchor: 'end' });
		}
	}

	// ---------- results ----------

	function renderResults(sets, st) {
		const span = sets.length > 1;
		const comp = sets[0].tris.length === 2;
		const L = st.labels.map(esc);
		const dim = st.scale === 'dim';
		const u = UNITS[st.units];
		const bs = betaSign(st);
		const turbine = st.machine === 'turbine';
		const v = (x) => fmt(x, dim ? 1 : 3);
		const a = (x) => fmt(x, 1) + '°';
		const sub = (s) => '<sub>' + s + '</sub>';
		const cell = (x, warn) => '<td' + (warn ? ' class="is-warn"' : '') + '>' + x + '</td>';
		const mixed = st.mixed && comp;
		const xm = mixed ? 'm' : 'x';
		const showU = span || mixed;
		const uRef = '<i>U</i>' + (mixed ? sub(L[st.ref]) : '');

		// Velocities and angles of every triangle.
		const heads = (showU ? ['<i>U</i>'] : []).concat(['<i>c</i>' + sub(xm), '<i>c</i>' + sub('θ'), '<i>c</i>', '<i>α</i>', '<i>w</i>' + sub('θ'), '<i>w</i>', '<i>β</i>']);
		let h = '<div class="vt-table-wrap"><table class="vt-table"><thead><tr><th>' + (span ? 'Radius' : 'Station') + '</th>' +
			heads.map((x) => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>';
		sets.forEach((set, k) => {
			set.tris.forEach((t, i) => {
				const where = span ? set.name + ' · ' : comp ? (i ? 'Rotor exit' : 'Rotor inlet') + ' · ' : '';
				h += '<tr' + (span && k > 0 && i === 0 ? ' class="vt-group-start"' : '') + '><td><span class="vt-swatch" style="background:' + COLORS[i] + '"></span>' + where + L[i] + '</td>' +
					(showU ? cell(v(t.U)) : '') +
					[v(t.cx), v(t.ct), v(t.c), a(t.alpha), v(bs * t.wt), v(t.w), a(bs * t.betaS)].map((x) => cell(x)).join('') + '</tr>';
			});
		});
		h += '</tbody></table></div>';
		h += '<p class="vt-note">' + (dim ? 'Velocities in ' + u.vel + '.'
			: 'Velocities as fractions of ' + uRef + (span ? ' at the mean radius.' : mixed ? ', the blade speed at rotor ' + (st.ref ? 'exit.' : 'inlet.') : '.')) +
			' Angles from the ' + (mixed ? 'meridional' : 'axial') + ' direction; ' +
			(bs < 0 ? '<i>c</i><sub>θ</sub> and α positive along <i>U</i>, <i>w</i><sub>θ</sub> and β positive against <i>U</i>.'
				: 'all swirl components and angles positive along <i>U</i>.') + '</p>';

		// Several radii: compare the stage parameters along the blade.
		if (span && comp) {
			const rows = sets.map((set) => ({ set, p: stageParams(set.tris[0], set.tris[1], st) }));
			h += '<p class="vt-subhead">Along the blade</p><div class="vt-table-wrap"><table class="vt-table"><thead><tr><th>Radius</th>' +
				['<i>r</i> / <i>r</i>' + sub('m'), 'φ', 'ψ', '<i>R</i>', turbine ? '<i>w</i>' + sub(L[1]) + ' / <i>w</i>' + sub(L[0]) : 'de Haller', 'Turning']
					.concat(dim ? ['Work (' + u.work + ')'] : []).map((x) => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>';
			rows.forEach(({ set, p }) => {
				const phi = Math.abs(p.phi1 - p.phi2) <= 1e-3 * Math.max(p.phi1, p.phi2) ? fmt(p.phi1, 3) : fmt(p.phi1, 3) + ' → ' + fmt(p.phi2, 3);
				h += '<tr><td>' + set.name + '</td>' + cell(fmt(set.k, 3)) + cell(phi) + cell(fmt(p.psi, 3), p.psi < 0) +
					cell(isFinite(p.R) ? fmt(p.R, 3) : '—', isFinite(p.R) && (p.R < 0 || p.R > 1)) +
					cell(fmt(p.deHaller, 3), !turbine && p.deHaller < 0.72) + cell(fmt(p.turning, 1) + '°') +
					(dim ? cell(fmt(p.work * u.perWork, 2)) : '') + '</tr>';
			});
			h += '</tbody></table></div>';
			const warn = rows.some(({ p }) => isFinite(p.R) && (p.R < 0 || p.R > 1)) || rows.some(({ p }) => !turbine && p.deHaller < 0.72);
			h += '<p class="vt-note">' + (st.vortex === 'free'
				? 'Free vortex: <i>c</i><sub>x</sub> and the work <i>U</i> Δ<i>c</i><sub>θ</sub> are the same at every radius.'
				: 'Forced vortex: <i>c</i><sub>θ</sub> ∝ <i>r</i>, with <i>c</i><sub>x</sub> from simple radial equilibrium, matched to its mean-radius value.') +
				(warn ? ' Orange values are outside the usual limits (reaction between 0 and 1' + (turbine ? '' : ', de Haller above 0.72') + ').' : '') + '</p>';
			results.innerHTML = h;
			return;
		}
		if (span) { results.innerHTML = h; return; }

		const stats = [];
		const stat = (label, value, note, warn) => stats.push({ label, value, note, warn });
		if (comp) {
			const p = stageParams(sets[0].tris[0], sets[0].tris[1], st);
			const sameCx = Math.abs(p.phi1 - p.phi2) <= 1e-3 * Math.max(p.phi1, p.phi2);
			stat('Flow coefficient φ', sameCx ? fmt(p.phi1, 3) : fmt(p.phi1, 3) + ' → ' + fmt(p.phi2, 3), '<i>c</i>' + sub(xm) + ' / ' + uRef);
			stat('Stage loading ψ', fmt(p.psi, 3), 'Δ<i>h</i><sub>0</sub> / ' + uRef + '²' + (p.psi < 0 ? ': negative, check the machine type' : ''), p.psi < 0);
			const Rok = isFinite(p.R);
			stat('Reaction <i>R</i>', Rok ? fmt(p.R, 3) : '—', Rok ? (p.R < 0 || p.R > 1 ? 'outside 0 to 1' : 'repeating stage') : 'no work done', Rok && (p.R < 0 || p.R > 1));
			// Euler work: U Δc_θ, or U c_θ at exit minus at inlet (reversed for a turbine) in mixed flow.
			const uct = (i) => '<i>U</i>' + sub(L[i]) + '<i>c</i>' + sub('θ' + L[i]);
			const workNote = !mixed ? '<i>U</i> Δ<i>c</i><sub>θ</sub>' : turbine ? uct(0) + ' − ' + uct(1) : uct(1) + ' − ' + uct(0);
			if (dim) stat(turbine ? 'Work output' : 'Work input', fmt(p.work * u.perWork, 2) + ' ' + u.work, workNote);
			stat('Rotor turning', fmt(p.turning, 1) + '°', '|β<sub>' + L[0] + '</sub> − β<sub>' + L[1] + '</sub>|');
			// The de Haller limit is an axial-compressor rule; in mixed flow the centrifugal term does part of the
			// diffusion, so the ratio is shown without a warning.
			const dh = p.deHaller;
			const dhWarn = !turbine && !mixed && dh < 0.72;
			stat(turbine || mixed ? 'Velocity ratio' : 'de Haller', fmt(dh, 3),
				'<i>w</i><sub>' + L[1] + '</sub> / <i>w</i><sub>' + L[0] + '</sub>' + (dhWarn ? ': below 0.72' : ''), dhWarn);
		} else {
			const t = sets[0].tris[0];
			stat('Flow coefficient φ', fmt(t.cx / t.U, 3), '<i>c</i><sub>x</sub> / <i>U</i>');
		}
		if (dim && mixed) {
			const [t0, t1] = sets[0].tris;
			stat('Blade speed <i>U</i>', fmt(t0.U, 1) + ' → ' + fmt(t1.U, 1), u.vel + ', rotor inlet → exit');
		} else if (dim) stat('Blade speed <i>U</i>', fmt(sets[0].tris[0].U, 1), u.vel);

		h += '<dl class="vt-stats">' + stats.map((x) =>
			'<div class="vt-stat' + (x.warn ? ' is-warn' : '') + '"><dt>' + x.label + '</dt><dd>' + x.value + '<small>' + x.note + '</small></dd></div>'
		).join('') + '</dl>';
		results.innerHTML = h;
	}

	// ---------- main loop ----------

	let last = null; // last successful drawing: { tris, st }

	function render() {
		const st = state();
		updateControls(st);
		const res = compute(st);
		$('err-U').textContent = res.errs.U || '';
		$('err-stage').textContent = res.errs.stage || '';
		$('err-0').textContent = res.errs[0] || '';
		$('err-1').textContent = res.errs[1] || '';
		$('err-span').textContent = res.errs.span || '';
		$('err-flow').textContent = res.errs.flow || '';
		root.querySelectorAll('.vt-field').forEach((f) => f.classList.remove('is-error'));
		[0, 1].forEach((i) => {
			if (res.errs[i]) ['a', 'b'].forEach((k) => $(k + '-' + i).parentNode.classList.add('is-error'));
		});
		if (res.errs.span) $('htr').parentNode.classList.add('is-error');
		if (res.errs.flow) $('rr').parentNode.classList.add('is-error');
		if (st.scale === 'dim' && st.uin === 'rpm') {
			const unit = ' ' + UNITS[st.units].vel;
			const lab = st.labels.map(esc);
			$('Uout').innerHTML = !res.U ? ''
				: st.mixed && !res.errs.flow ? res.Us.map((x, i) => '<i>U</i><sub>' + lab[i] + '</sub> = ' + fmt(x, 1) + unit).join(' · ')
				: '<i>U</i> = ' + fmt(res.U, 1) + unit + (st.span === 'hmt' && !st.mixed ? ' at the mean radius' : '');
		}

		const ok = Object.keys(res.errs).length === 0;
		fig.classList.toggle('is-stale', !ok);
		results.classList.toggle('is-stale', !ok);
		$('stale').hidden = ok;
		if (!ok) {
			$('stale').textContent = 'Fix the inputs marked in red to update the plot.';
			return;
		}
		last = { tris: res.tris, st };
		draw(res.sets, st);
		renderResults(res.sets, st);
	}

	// ---------- shareable state in the URL ----------

	function serialize() {
		const p = new URLSearchParams();
		keyed.forEach((e) => {
			if (e.type === 'radio') { if (e.checked) p.set(e.dataset.key, e.value); }
			else if (e.type === 'checkbox') p.set(e.dataset.key, e.checked ? '1' : '0');
			else p.set(e.dataset.key, e.value);
		});
		return p;
	}

	function applyParams(p) {
		keyed.forEach((e) => {
			const k = e.dataset.key;
			if (!p.has(k)) return;
			const v = p.get(k);
			if (e.type === 'radio') { if (e.value === v) e.checked = true; }
			else if (e.type === 'checkbox') e.checked = v === '1';
			else if (e.tagName === 'SELECT') { if (Array.from(e.options).some((o) => o.value === v)) e.value = v; }
			else e.value = v.slice(0, 32);
		});
	}

	function saveHash() {
		try { history.replaceState(null, '', '#' + serialize().toString()); } catch (e) { /* ignore */ }
	}

	// ---------- events ----------

	form.addEventListener('input', (e) => {
		const t = e.target;
		if (t.tagName === 'SELECT' || t.type === 'radio' || t.type === 'checkbox') return; // handled on change
		render();
		saveHash();
	});

	form.addEventListener('change', (e) => {
		const t = e.target;
		const st = state();
		const prev = last;
		const sameFrame = prev && prev.st.scale === st.scale && prev.st.units === st.units;
		if (t.name === 'scale') onScaleChange(st);
		else if (t.id === 'vt-units') onUnitsChange(st);
		else if (t.id === 'vt-uin') onBladeInputChange(st);
		else if (t.id === 'vt-conv') onConventionChange();
		else if (t.name === 'machine') onMachineChange(t.value);
		else if (t.id === 'vt-example') { applyExample(t.value); t.value = ''; }
		else if (/^vt-def-\d$/.test(t.id)) {
			// Keep the same triangle: fill the newly chosen inputs from it.
			const i = Number(t.id.slice(-1));
			if (sameFrame && prev.tris[i]) fillStation(i, prev.tris[i], state());
		} else if (t.id === 'vt-define' && sameFrame && prev.tris.length === 2) {
			if (st.define === 'stage') fillStage(prev.tris, st);
			else prev.tris.forEach((tri, i) => fillStation(i, tri, st));
		} else if (t.name === 'mode' && st.mode === 'single' && sameFrame && prev.st.define === 'stage' && prev.tris[0]) {
			fillStation(0, prev.tris[0], st);
		}
		render();
		saveHash();
	});

	$('reset').addEventListener('click', () => {
		applyParams(defaults);
		try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
		render();
	});

	function svgMarkup() {
		const clone = svg.cloneNode(true);
		clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
		return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
	}

	function download(blob, name) {
		const a = document.createElement('a');
		a.href = URL.createObjectURL(blob);
		a.download = name;
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(a.href), 2000);
	}

	$('dl-svg').addEventListener('click', () => {
		download(new Blob([svgMarkup()], { type: 'image/svg+xml' }), 'velocity-triangles.svg');
	});

	$('dl-png').addEventListener('click', () => {
		const vb = svg.viewBox.baseVal;
		const k = 2;
		const url = URL.createObjectURL(new Blob([svgMarkup()], { type: 'image/svg+xml' }));
		const img = new Image();
		img.onload = () => {
			const cv = document.createElement('canvas');
			cv.width = vb.width * k;
			cv.height = vb.height * k;
			const ctx = cv.getContext('2d');
			ctx.fillStyle = '#fff';
			ctx.fillRect(0, 0, cv.width, cv.height);
			ctx.drawImage(img, 0, 0, cv.width, cv.height);
			URL.revokeObjectURL(url);
			cv.toBlob((b) => download(b, 'velocity-triangles.png'), 'image/png');
		};
		img.src = url;
	});

	$('copy').addEventListener('click', () => {
		const url = location.href.split('#')[0] + '#' + serialize().toString();
		const btn = $('copy');
		const done = () => {
			btn.textContent = 'Link copied';
			setTimeout(() => { btn.textContent = 'Copy link'; }, 1600);
		};
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(url).then(done, () => window.prompt('Copy this link:', url));
		} else {
			window.prompt('Copy this link:', url);
		}
	});

	let resizeTimer;
	window.addEventListener('resize', () => {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(() => { if (last) render(); }, 150);
	});

	const defaults = serialize();
	if (location.hash.length > 1) {
		try { applyParams(new URLSearchParams(location.hash.slice(1))); } catch (e) { /* ignore a bad link */ }
	}
	render();
})();
