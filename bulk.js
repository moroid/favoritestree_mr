const ja = /^ja/i.test(await GetLangId());
const text = function (en, jp) { return ja ? jp : en; };
const args = window.dialogArguments;
const rows = JSON.parse(await args.Rows);
const content = document.getElementById("Content");
const ok = document.getElementById("ButtonOk");
const cancel = document.getElementById("ButtonCancel");
document.title = text("Edit favorite links", "リンク一括修正");
content.style.cssText = "padding:8px; padding-bottom:55px;";

const field = function (caption) {
	const label = document.createElement("label");
	label.style.cssText = "display:block; margin-bottom:6px;";
	label.innerText = caption;
	const input = document.createElement("input");
	input.type = "text";
	input.style.cssText = "display:block; width:100%; box-sizing:border-box;";
	label.appendChild(input);
	content.appendChild(label);
	return input;
};
const find = field(text("Find", "検索する文字列"));
const replacement = field(text("Replace with", "置換後の文字列"));
const helpButton = document.createElement("button");
helpButton.type = "button";
helpButton.innerText = text("▸ Wildcard help", "▸ ワイルドカードの使い方");
helpButton.setAttribute("aria-expanded", "false");
helpButton.style.cssText = "display:block; margin:4px 0;";
const hint = document.createElement("div");
hint.style.cssText = "display:none; margin:4px 0 8px; white-space:pre-wrap;";
hint.textContent = text(
	"* matches zero or more characters and ? matches one character within a single path component.\nUse $1, $2, and so on in the replacement to reuse each wildcard match in order.\nExample: report_*.xlsx → monthly_$1.xlsx\nreport_2025.xlsx becomes monthly_2025.xlsx.",
	"* は0文字以上、? は1文字に一致します。どちらもパスの区切り（\\）を越えて一致しません。\n置換後に $1、$2 を使うと、各ワイルドカードに一致した文字を順番に再利用できます。\n例：検索「報告書_*.xlsx」 → 置換「月報_$1.xlsx」\n「報告書_2025.xlsx」は「月報_2025.xlsx」になります。"
);
hint.textContent += text(
	"\nSeparate multiple find and replacement entries with semicolons. Entries are applied in order. Leave a replacement empty to delete its match.",
	"\n複数条件は検索・置換の両欄をセミコロン（;）で区切り、左から順に適用します。置換欄を空にすると一致部分を削除します。"
);
helpButton.onclick = function () {
	const expand = hint.style.display == "none";
	hint.style.display = expand ? "" : "none";
	helpButton.innerText = (expand ? "▾ " : "▸ ") + text("Wildcard help", "ワイルドカードの使い方");
	helpButton.setAttribute("aria-expanded", String(expand));
};
content.appendChild(helpButton);
content.appendChild(hint);
const previewButton = document.createElement("button");
previewButton.type = "button";
previewButton.innerText = text("Preview", "プレビュー");
content.appendChild(previewButton);
const status = document.createElement("div");
status.setAttribute("role", "status");
content.appendChild(status);
const list = document.createElement("div");
list.style.cssText = "overflow:auto; max-height:52vh;";
list.onselectstart = function (ev) {
	ev = ev || window.event;
	if (ev.stopPropagation) {
		ev.stopPropagation();
	}
	ev.cancelBubble = true;
	return true;
};
content.appendChild(list);
let changes = [];
let ready = false;

const cellStyle = "border:1px solid #aaa; padding:5px; vertical-align:top; white-space:pre-wrap; word-break:break-all;";
const draw = function (results) {
	list.innerHTML = "";
	const table = document.createElement("table");
	table.style.cssText = "width:100%; table-layout:fixed; border-collapse:collapse;";
	const header = document.createElement("tr");
	[text("Before", "変更前"), text("After", "変更後")].forEach(function (title) {
		const cell = document.createElement("th");
		cell.style.cssText = cellStyle + "text-align:left;";
		cell.textContent = title;
		header.appendChild(cell);
	});
	table.appendChild(header);
	for (let i = 0; i < rows.length; ++i) {
		const row = rows[i];
		const result = results && results[row.index];
		const tr = document.createElement("tr");
		const original = document.createElement("td");
		const updated = document.createElement("td");
		original.style.cssText = updated.style.cssText = cellStyle;
		original.title = row.name;
		updated.title = row.name;
		const beforeParts = result ? result.before : [[row.command, false]];
		beforeParts.forEach(function (part) { render(original, part[0], part[1] ? "#0057c2" : ""); });
		if (result) {
			result.after.forEach(function (part) { render(updated, part[0], part[1] ? "#c21c1c" : ""); });
		} else if (results) {
			render(updated, row.command);
		}
		tr.appendChild(original);
		tr.appendChild(updated);
		table.appendChild(tr);
	}
	list.appendChild(table);
};

const invalidate = function () {
	ready = false;
	changes = [];
	ok.disabled = true;
	draw(null);
	status.innerText = "";
};
find.oninput = invalidate;
replacement.oninput = invalidate;

const pattern = function (value) {
	let source = "";
	let groups = 0;
	for (let i = 0; i < value.length; ++i) {
		const c = value.charAt(i);
		if (c == "*" || c == "?") {
			source += c == "*" ? "([^\\\\/]*?)" : "([^\\\\/])";
			++groups;
		} else {
			source += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		}
	}
	return { regex: new RegExp(source, "gi"), groups: groups };
};
const render = function (parent, value, color) {
	const span = document.createElement("span");
	span.className = "selectable";
	span.style.userSelect = "text";
	span.style.webkitUserSelect = "text";
	span.textContent = value;
	if (color) {
		span.style.color = color;
		span.style.fontWeight = "bold";
		span.style.textDecoration = "underline";
	}
	parent.appendChild(span);
};
draw(null);
previewButton.onclick = function () {
	invalidate();
	if (!find.value) {
		MessageBox(text("Enter text to find.", "検索する文字列を入力してください。"), document.title, MB_OK);
		return;
	}
	const searches = find.value.split(";");
	const replacements = replacement.value.split(";");
	if (searches.length != replacements.length || searches.some(function (value) { return !value || /^\*+$/.test(value); })) {
		MessageBox(text("Enter the same number of valid search and replacement entries.", "検索・置換の条件数を揃え、検索条件には通常の文字を1文字以上入力してください。"), document.title, MB_OK);
		return;
	}
	const rules = [];
	for (let i = 0; i < searches.length; ++i) {
		const compiled = pattern(searches[i]);
		const refs = replacements[i].match(/\$[1-9][0-9]*/g) || [];
		if (refs.some(function (ref) { return Number(ref.slice(1)) > compiled.groups; })) {
			MessageBox(text("The replacement refers to a missing wildcard.", "置換後の番号に対応するワイルドカードがありません。"), document.title, MB_OK);
			return;
		}
		rules.push({ regex: compiled.regex, replacement: replacements[i] });
	}
	const results = {};
	for (let i = 0; i < rows.length; ++i) {
		const row = rows[i];
		const before = row.command;
		let after = before;
		for (let j = 0; j < rules.length; ++j) {
			const rule = rules[j];
			after = after.replace(rule.regex, function () {
				const match = arguments;
				return rule.replacement.replace(/\$([1-9][0-9]*)/g, function (all, n) {
					return match[Number(n)] || "";
				});
			});
		}
		if (after == before) continue;
		let start = 0, end = 0;
		while (start < before.length && start < after.length && before.charAt(start) == after.charAt(start)) ++start;
		while (end < before.length - start && end < after.length - start &&
			before.charAt(before.length - 1 - end) == after.charAt(after.length - 1 - end)) ++end;
		const beforeParts = [[before.slice(0, start), false], [before.slice(start, before.length - end), true], [before.slice(before.length - end), false]];
		const afterParts = [[after.slice(0, start), false], [after.slice(start, after.length - end), true], [after.slice(after.length - end), false]];
		changes.push({ index: row.index, before: before, after: after });
		results[row.index] = { before: beforeParts, after: afterParts };
	}
	draw(results);
	status.innerText = text("Changes: ", "変更件数：") + changes.length;
	ready = changes.length > 0;
	ok.disabled = !ready;
};
ok.innerText = text("Apply", "変更を保存");
ok.disabled = true;
cancel.innerText = text("Cancel", "キャンセル");
cancel.onclick = function () { CloseWindow(); };
ok.onclick = async function () {
	if (!ready) return;
	ok.disabled = true;
	try {
		const result = await args.Save(JSON.stringify(changes));
		if (result == "ok") {
			CloseWindow();
			return;
		}
		await MessageBox(result == "changed"
			? text("Favorites changed. Reopen the editor.", "お気に入りが更新されました。画面を開き直してください。")
			: text("Could not save changes.", "変更を保存できませんでした。"), document.title, MB_OK);
	} catch (e) {
		await MessageBox(text("Could not save changes.", "変更を保存できませんでした。"), document.title, MB_OK);
	}
	ready = false;
};
document.getElementById("StartupStatus").innerText = "";
find.focus();
