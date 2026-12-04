const ja = /^ja/i.test(await GetLangId());
const text = function (en, jp) { return ja ? jp : en; };
const args = window.dialogArguments;
const content = document.getElementById("Content");
const ok = document.getElementById("ButtonOk");
const cancel = document.getElementById("ButtonCancel");
document.title = text("Favorite information", "お気に入りの情報");
content.style.padding = "8px";

const title = document.createElement("div");
title.innerText = await args.Title;
content.appendChild(title);

const label = document.createElement("label");
label.innerText = text("Target", "リンク先");
const input = document.createElement("textarea");
input.style.cssText = "display:block; box-sizing:border-box; width:100%; font:inherit;";
input.rows = 3;
const original = String(await args.Command);
input.value = original;
label.appendChild(input);
content.appendChild(label);

const status = document.createElement("div");
status.setAttribute("role", "status");
if (await args.HasProperties) {
	const properties = document.createElement("button");
	properties.type = "button";
	properties.innerText = text("Properties", "プロパティ");
	properties.onclick = async function () {
		const error = text("Could not open target properties.", "リンク先のプロパティを開けませんでした。");
		try {
			if (!await args.Properties(input.value)) await MessageBox(error, document.title, MB_OK);
		} catch (e) {
			await MessageBox(error, document.title, MB_OK);
		}
	};
	content.appendChild(properties);
}
content.appendChild(status);

ok.innerText = text("Save", "保存");
cancel.innerText = text("Cancel", "キャンセル");
cancel.onclick = function () { CloseWindow(); };
ok.disabled = false;
ok.onclick = async function () {
	const value = input.value.replace(/^\s+|\s+$/g, "");
	if (!value) {
		await MessageBox(text("Enter a target.", "リンク先を入力してください。"), document.title, MB_OK);
		input.focus();
		return;
	}
	ok.disabled = true;
	try {
		const result = input.value == original ? "ok" : await args.Save(value);
		if (result == "ok") {
			CloseWindow();
			return;
		}
		await MessageBox(result == "changed"
			? text("Favorites changed. Reopen this window and try again.", "お気に入りが更新されました。この画面を開き直してください。")
			: text("Could not save the target.", "リンク先を保存できませんでした。"), document.title, MB_OK);
	} catch (e) {
		await MessageBox(text("Could not save the target.", "リンク先を保存できませんでした。"), document.title, MB_OK);
	} finally {
		ok.disabled = false;
	}
};
document.getElementById("StartupStatus").innerText = "";
input.focus();
