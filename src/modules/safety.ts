import { escapeHtml as esc } from "@nexly/utils";
import { request } from "./api";
import { user } from "./user";
import { openChat } from "./chats";
import { social } from "./social";

type Target = "profile"|"post"|"message"|"note"|"friend";
export const actions = (peer: string | undefined, target: Target = "profile", id = peer, text = ""): string => {
  if (!id || !user.profile || (peer === user.profile.uid && target === "profile")) {return "";}
  return `<button type="button" class="more-social" aria-label="Другие действия" aria-haspopup="dialog"
    data-object="${target}" data-key="${esc(id)}" data-owner="${esc(peer ?? "")}" data-text="${esc(text)}">•••</button>`;
};

function showActions(btn: HTMLButtonElement): void {
  const {object:target,key:id,owner:peer,text} = btn.dataset;
  const weeklyMessage = target === "message" && btn.closest(".conversation__panel")?.querySelector(".week_chat");
  const other = peer && peer !== user.profile?.uid && !weeklyMessage;
  const blocked = social.settings?.blocks.some(b=>b.uid===peer);
  const dialog = document.createElement("dialog");
  dialog.className="safety";
  const option = (action: string, label: string) => {
    const style = action === "delete" || action === "remove-friend" || action === "block"
      ? "button_danger"
      : "button_outline";
    return `<button type="button" class="button ${style}" data-option="${action}">${label}</button>`;
  };
  const cancel = option("close","Отмена");
  dialog.innerHTML=`<form>
    ${target==="message" ? option("forward","Переслать в Избранное") + (peer === user.profile?.uid ? (text ? option("edit","Изменить текст") : "") + option("delete","Удалить сообщение") : "") : ""}
    ${target==="note" ? (text ? option("edit","Изменить текст") : "")+option("delete","Удалить сообщение") : ""}
    ${target === "friend" ? option("remove-friend", "Удалить из друзей") : ""}
    ${other ? blocked ? option("unblock","Разблокировать") : option("block","Заблокировать пользователя") : ""}
    ${cancel}</form><small role="alert"></small>`;
  if (target === "post") {
    const files = btn.closest(".post")?.querySelectorAll<HTMLAnchorElement>(
      ".attachment-link[download]:not(.post__comments *)",
    );
    const cancelButton = dialog.querySelector('[data-option="close"]')!;
    files?.forEach((file) => {
      const link = document.createElement("a");
      link.className = "button button_outline";
      link.href = file.href;
      link.download = file.textContent ?? "";
      link.textContent = files.length === 1 ? "Скачать файл" : "Скачать " + link.download;
      link.onclick = () => dialog.close();
      cancelButton.before(link);
    });
  }
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
  const form=dialog.querySelector("form")!;
  const error=dialog.querySelector("small")!;
  let action="";
  form.onclick=e=>{
    const value=(e.target as HTMLElement).closest("button")?.dataset.option;
    if(!value){return;}
    if(value==="close"){dialog.close();return;}
    if (value === "remove-friend") {
      dialog.close();
      btn.dispatchEvent(new Event("remove-friend", { bubbles: true }));
      return;
    }
    action=value;
    const label: Record<string,string>={block:"Заблокировать",unblock:"Разблокировать",delete:"Удалить",edit:"Сохранить"};
    if(value==="forward"){form.requestSubmit();return;}
    const body = value==="edit" ? `<label>Текст сообщения<textarea name="details" maxlength="256" required>${esc(text ?? "")}</textarea></label>` :
      value==="delete" ? (target === "note" ? "Удалить сообщение из Избранного?" : "Удалить сообщение у всех участников чата?") :
      value==="block" ? "Дружба и знакомство завершатся. История переписки сохранится." : "Разрешить общение согласно настройкам приватности?";
    const confirmClass = value === "block" || value === "delete" ? "safety__destructive" : "button_primary";
    form.innerHTML=`${body}<button class="button ${confirmClass}" type="submit">${label[action]}</button>${cancel}`;
    form.querySelector("textarea,button")?.scrollIntoView({block:"nearest"});
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(form.inert || !action){return;}
    form.inert=true;
    const data=new FormData(form);
    const block=action==="block";
    const details=String(data.get("details")??"");
    const note=["edit","delete"].includes(action);
    let problem="";
    if(action==="unblock"){
      problem = peer ? await social.act({ action: "unblock", id: peer }) : "Пользователь не найден";
    }else if(action==="forward"){
      const saved=await openChat(user.profile!.uid);
      const res=saved.data?.uid && await request("POST","/chats/send",{body:{chat_uid:saved.data.uid,message_text:"Пересланное сообщение",repost_from:id}});
      if(!res || res.status!==201){problem="Не удалось переслать сообщение";}
    }else{
      const res=await request("POST",note?"/profile/note":"/profile/safety",{body:{
        action,target:action==="block" ? "profile" : target,id:action==="block"?peer:id,
        text:details,
      }});
      if(res.status!==200){problem=res.data?.message || "Не удалось выполнить действие";}
    }
    form.inert=false;
    error.textContent=problem;
    if(problem){return;}
    const refresh=block||["unblock","edit","delete"].includes(action);
    if(refresh){dialog.onclose=()=>{dialog.remove();location.reload();};}
    if(action==="forward"){
      form.innerHTML="Сохранено в Избранном"+option("close","Готово");
    }else{dialog.close();}
  };
}

document.addEventListener("click",event=>{
  const btn=(event.target as Element).closest<HTMLButtonElement>("button[data-object]");
  if(btn){showActions(btn);}
});
