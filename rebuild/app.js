import { supabase } from "../supabase.js";

const $ = (id) => document.getElementById(id);
const qs = (selector, root = document) => root.querySelector(selector);
const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];
let session = null;
let account = null;
let authMode = "signin";
let selectedImageCamera = "AI Smart Camera";
let selectedImageRatio = "4:5";
let selectedStylePreset = "Realistic";
let creditClockTimer = null;
let uploadedImageAnalysis = null;
let authGeneration = 0;

function messageText(value) {
  if(typeof value==="string" && value.trim()) return value.trim();
  if(typeof Event!=="undefined" && value instanceof Event){
    const target=value.target||value.currentTarget;
    const detail=target?.dataset?.error||target?.dataset?.message||target?.title||target?.ariaLabel;
    if(detail) return detail;
    if(value.type==="click") return "Please wait for OBITREND to finish the current action, then try again.";
    if(value.type==="change") return "OBITREND could not process that selection. Please try again.";
    return "OBITREND could not complete that action. Please try again.";
  }
  if(value?.name==="AbortError") return "The action was cancelled. No changes were made.";
  if(value?.message && typeof value.message==="string") return value.message;
  if(value?.error && typeof value.error==="string") return value.error;
  if(value?.reason && typeof value.reason==="string") return value.reason;
  if(value && typeof value==="object"){
    try{
      const nested=value.message||value.error||value.reason||value.data?.message||value.data?.error||value.data?.reason;
      if(typeof nested==="string" && nested.trim()) return nested.trim();
      const status=Number(value.status||value.statusCode||0);
      if(status>=500)return "The OBITREND service is temporarily unavailable. Please try again in a moment.";
      if(status===429)return "Too many requests. Please wait a moment and try again.";
      if(status===401)return "Your session has expired. Please sign in again.";
      if(status===403)return "This feature is not available for your current plan.";
      if(status===413)return "The uploaded request is too large. Please use a smaller image.";
      return "OBITREND could not complete the request. Please check your connection and try again.";
    }catch{}
  }
  return "OBITREND could not complete the request. Please check your connection and try again.";
}
function safeMessage(error) { const message=messageText(error); if(/invalid login credentials/i.test(message))return "Email or password is incorrect."; if(/email not confirmed/i.test(message))return "Please confirm your email before signing in."; if(/already registered|already exists/i.test(message))return "That email is already registered. Try signing in."; if(/password/i.test(message)&&/6/i.test(message))return "Password must be at least 6 characters."; return message.length>180?"Unable to complete that request right now.":message; }
function friendlyGenerationMessage(error){
  const message=messageText(error);
  const status=Number(error?.status||0);
  const normalized=message.toLowerCase();
  if(!navigator.onLine || /failed to fetch|networkerror|network error|load failed|offline|internet connection|connection.*lost|could not be reached/i.test(normalized))return "No internet connection. Please check your Wi-Fi or mobile data and try again.";
  if(/image credits?.*(finished|empty|exhausted)|no image credits|not enough.*image credits|insufficient.*image credits|image credit.*0/i.test(normalized))return "Your 2 free image credits are finished. If you want to keep creating photorealistic images with OBITREND, upgrade to Pro to continue.";
  if(/not enough credits to run this task|insufficient.*provider.*credits|provider.*credits|provider.*api quota|no available api quota|api quota|runway.*credits/i.test(normalized))return "Image generation is temporarily unavailable. Our image service is currently out of available capacity. Your OBITREND credit has been automatically restored because no image was generated. Please try again later.";
  if(status===401||/unauthorized|authentication failed|sign in again/i.test(normalized))return "Your session has expired. Please sign in again and try again.";
  if(status===403||/pro is required|upgrade to pro|monthly pro/i.test(normalized))return "This image feature requires an active OBITREND Pro plan.";
  if(status===413||/too large|payload.*large|10 mb|10mb/i.test(normalized))return "The image is too large. Please choose a smaller image and try again.";
  if(status===429&&/no credits remaining|insufficient_quota|credit_balance_exhausted|add credits to continue using the api/i.test(normalized))return "The AI image service is temporarily unavailable because its provider credits are exhausted. Your OBITREND image credit is restored automatically when no image is generated. Please try again after the image service is funded.";
  if(status===429||/rate limit|too many requests|too many/i.test(normalized))return "Too many generation requests were sent. Please wait a moment and try again.";
  if(/unsupported.*image|invalid.*image|image.*not.*supported|asset.*invalid|invalid asset/i.test(normalized))return "The selected image cannot be used. Please choose a valid JPG, PNG, or supported fashion image and try again.";
  if(/timed out|timeout/i.test(normalized))return "The image generation took too long to respond. Please try again.";
  if(status>=500||/temporarily unavailable|internal server error|service unavailable|bad gateway|gateway timeout/i.test(normalized))return "The image generation service is temporarily unavailable. Please try again in a moment. Your credit is restored when no image is generated.";
  return message||"Unable to generate the image right now. Please try again.";
}
function setAuthStatus(message="",type=""){const el=$("authStatus");el.textContent=message;el.className=`form-status ${type}`.trim();}
function showOAuthCallbackError(){
  const callbackError=window.obitrendOAuthCallbackError;
  if(!callbackError)return;
  showAuth();
  const detail=safeMessage(callbackError.message||callbackError.code||"Unknown callback error.");
  setAuthStatus(`Google sign-in could not be completed: ${detail}`,"error");
}
function toast(message){const el=$("toast");const safe=messageText(message);el.textContent=safe;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),2600);}
function setAuthMode(mode){authMode=mode;const signIn=mode==="signin";$("signInTab")?.classList.toggle("active",signIn);$("signUpTab")?.classList.toggle("active",!signIn);$("signInBtn")?.classList.toggle("hidden",!signIn);$("signUpBtn")?.classList.toggle("hidden",signIn);$("forgotBtn")?.classList.toggle("hidden",!signIn);if($("authPassword"))$("authPassword").autocomplete=signIn?"current-password":"new-password";setAuthStatus("");}
async function authAction(kind){const email=$("authEmail").value.trim().toLowerCase(),password=$("authPassword").value;if(!email||!email.includes("@"))return setAuthStatus("Enter a valid email address.","error");if(password.length<6)return setAuthStatus("Password must be at least 6 characters.","error");$("signInBtn").disabled=true;$("signUpBtn").disabled=true;setAuthStatus(kind==="signin"?"Signing in…":"Creating your account…");try{const result=kind==="signin"?await supabase.auth.signInWithPassword({email,password}):await supabase.auth.signUp({email,password});if(result.error)throw result.error;if(kind==="signup"&&!result.data.session){setAuthStatus("Account created. Check your email if confirmation is required, then sign in.");setAuthMode("signin");$("authPassword").value="";return;}await handlePasswordRecoverySession();
loadSession();}catch(error){console.error("OBITREND auth error:",error);setAuthStatus(safeMessage(error),"error");}finally{$("signInBtn").disabled=false;$("signUpBtn").disabled=false;}}async function resetPassword(){const email=$("authEmail").value.trim().toLowerCase();if(!email||!email.includes("@"))return setAuthStatus("Enter your email first.","error");const button=$("forgotBtn");if(button)button.disabled=true;setAuthStatus("Sending password reset email…");try{const redirectTo=window.location.origin+"/";const result=await supabase.auth.resetPasswordForEmail(email,{redirectTo});if(result.error)throw result.error;setAuthStatus("Password reset email sent. Check your inbox and spam folder.","success");}catch(error){console.error("OBITREND password recovery error:",error);const message=messageText(error);if(/redirect|url/i.test(message))setAuthStatus("Password reset is not configured for this app URL yet.","error");else if(/rate|limit|too many/i.test(message))setAuthStatus("Too many reset requests. Please wait a few minutes and try again.","error");else setAuthStatus(message||"Unable to send the password reset email.","error");}finally{if(button)button.disabled=false;}}async function finishPasswordReset(){
  const password=String($("resetPasswordInput")?.value||"");
  const confirm=String($("resetPasswordConfirmInput")?.value||"");
  if(password.length<6)return setAuthStatus("Password must be at least 6 characters.","error");
  if(password!==confirm)return setAuthStatus("Passwords do not match. Retype the same password.","error");
  const button=$("resetPasswordBtn");
  if(button)button.disabled=true;
  try{
    // Always re-read the Supabase session immediately before changing the
    // password. Recovery callbacks can finish asynchronously on mobile.
    let currentSession=session;
    const current=await supabase.auth.getSession();
    if(current?.data?.session){
      currentSession=current.data.session;
      session=currentSession;
    }

    // If the recovery URL still contains a PKCE code, exchange it now.
    if(!currentSession){
      const recoveryCode=new URLSearchParams(window.location.search).get("code")||"";
      if(recoveryCode){
        const exchanged=await supabase.auth.exchangeCodeForSession(recoveryCode);
        if(exchanged.error)throw exchanged.error;
        currentSession=exchanged.data?.session||null;
        session=currentSession;
      }
    }

    if(!currentSession)throw new Error("Your password reset session has expired. Please tap Forgot password? and request a new reset email.");

    const result=await supabase.auth.updateUser({password});
    if(result.error)throw result.error;
    if($("resetPasswordInput"))$("resetPasswordInput").value="";
    if($("resetPasswordConfirmInput"))$("resetPasswordConfirmInput").value="";
    $("resetPasswordPanel")?.classList.add("hidden");
    try{history.replaceState({},document.title,window.location.pathname);}catch{}
    setAuthStatus("Password changed successfully. Welcome back to OBITREND.","success");
    if(session){
      showDashboard();
      await loadAccount();
    }else{
      await loadSession();
    }
  }catch(error){
    console.error("OBITREND password reset completion error:",error);
    setAuthStatus(safeMessage(error),"error");
  }finally{
    if(button)button.disabled=false;
  }
}
async function handlePasswordRecoverySession(){
  const hash=window.location.hash||"";
  const search=window.location.search||"";
  const isRecoveryHash=/access_token=/.test(hash)&&/type=recovery/.test(hash);
  const recoveryCode=new URLSearchParams(search).get("code")||"";
  const hasRecoveryCode=Boolean(recoveryCode);

  // Supabase uses the PKCE flow for this app. Recovery links can return
  // with a one-time ?code=... instead of an access-token hash. Exchange
  // that code before showing the password form so updateUser() has a
  // real authenticated recovery session.
  if(hasRecoveryCode){
    try{
      const result=await supabase.auth.exchangeCodeForSession(recoveryCode);
      if(result.error)throw result.error;
      session=result.data?.session||session;
      try{history.replaceState({},document.title,window.location.pathname);}catch{}
    }catch(error){
      console.error("OBITREND password recovery session exchange error:",error);
      showAuth();
      $("resetPasswordPanel")?.classList.remove("hidden");
      $("forgotBtn")?.classList.add("hidden");
      $("signInBtn")?.classList.add("hidden");
      $("signUpBtn")?.classList.add("hidden");
      setAuthStatus("Password reset link is invalid or has expired. Request a new password reset email.","error");
      return true;
    }
  }

  if(isRecoveryHash||hasRecoveryCode){
    showAuth();
    $("resetPasswordPanel")?.classList.remove("hidden");
    $("forgotBtn")?.classList.add("hidden");
    $("signInBtn")?.classList.add("hidden");
    $("signUpBtn")?.classList.add("hidden");
    setAuthStatus("Enter and retype your new password.","success");
    return true;
  }
  return false;
}
async function recoverPaymentSession() {
  const params = new URLSearchParams(window.location.search);
  let handoff = params.get("obitrend_handoff") || "";
  let pendingReference = params.get("reference") || params.get("trxref") || params.get("trx_ref") || "";
  if (!handoff) {
    try { handoff = localStorage.getItem("obitrend_payment_handoff") || ""; } catch {}
  }
  if (!pendingReference) {
    try { pendingReference = localStorage.getItem("obitrend_pending_payment_reference") || ""; } catch {}
  }
  if (!handoff && !pendingReference) return false;

  try {
    const headers = {
      Accept: "application/json"
    };

    /*
      If the Supabase session survived the Paystack redirect, send it.
      The backend can then fulfill the payment directly for the
      authenticated account instead of requiring a second login.
    */
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const endpoint = handoff
      ? "/api/paystack?obitrend_handoff=" + encodeURIComponent(handoff)
      : "/api/paystack?reference=" + encodeURIComponent(pendingReference);
    const response = await fetch(
      endpoint,
      {
        headers,
        cache: "no-store"
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data?.ok) {
      throw new Error(
        messageText(data?.error) ||
        "Unable to restore your payment."
      );
    }

    try {
      localStorage.removeItem("obitrend_payment_handoff");
      localStorage.removeItem("obitrend_pending_payment_reference");
    } catch {}

    /*
      When no session existed, the backend returns a recovery URL.
      When the session already exists, it returns the fulfillment
      result directly.
    */
    if (data?.recovery_url) {
      window.location.replace(data.recovery_url);
      return true;
    }

    return true;
  } catch (error) {
    console.error("OBITREND payment recovery error:", error);
    return false;
  }
}
async function loadSession(){
  const loadGeneration = authGeneration;
  const result=await supabase.auth.getSession();

  if(result.error){
    console.error(result.error);
    if(await recoverPaymentSession())return;
    if(loadGeneration !== authGeneration)return;
    showAuth();
    showOAuthCallbackError();
    return;
  }

  session=result.data.session||null;

  if(await handlePasswordRecoverySession())return;

  if(!session){
    if(await recoverPaymentSession())return;
    if(loadGeneration !== authGeneration)return;
    showAuth();
    showOAuthCallbackError();
    return;
  }

  /*
    Process a Paystack handoff even when the existing Supabase
    session is still valid. This is the important path for users
    who finish checkout and are returned directly to the dashboard.
  */
  const paymentRecovered = await recoverPaymentSession();

  showDashboard();
  await loadAccount();
  initSecurityLocks();

  if(paymentRecovered){
    await loadAccount();
    openPage("credits");
    toast("Payment confirmed. Your purchased credits are now available.");
    window.history.replaceState({},document.title,window.location.pathname);
    return;
  }

  await verifyReturnedPayment();
}

async function loadAccount(){if(!session?.access_token)return;try{const response=await fetch("/api/account",{method:"GET",headers:{Accept:"application/json",Authorization:`Bearer ${session.access_token}`},cache:"no-store"});const data=await response.json().catch(()=>({}));if(!response.ok||!data?.ok)throw new Error(data?.error||"Unable to load your account.");account=data.account;renderAccount();}catch(error){console.error("OBITREND account error:",error);account={user:{email:session.user?.email||"",obitrendUserId:""},imageCredits:{free:0,freeTotal:2,pro:0,proTotal:0,available:0},pro:{active:false,planName:null,credits:0},video:{seconds:0}};renderAccount();toast("Signed in. Account details are still loading.");}}
function renderAccount(){const user=account?.user||{},images=account?.imageCredits||{},pro=account?.pro||{},video=account?.video||{},email=user.email||session?.user?.email||"Creator",letter=email.charAt(0).toUpperCase()||"O",proCredits=Number(images.pro||0),freeCredits=Number(images.free||0),available=pro.active?proCredits:Math.max(0,freeCredits),videoSeconds=Number(video.seconds||0);const setText=(id,value)=>{const el=$(id);if(el)el.textContent=String(value??"");};const setValue=(id,value)=>{const el=$(id);if(el)el.value=String(value??"");};setText("profileName",email.split("@")[0]||"Creator");setText("avatarLetter",letter);setText("accountAvatar",letter);setText("accountEmail",email);setText("accountId",user.obitrendUserId||"Authenticated OBITREND account");setText("accountLocation",[user.city,user.country].filter(Boolean).join(", ")||"Profile location not set");setText("ledgerAvailableCredits",available);setText("ledgerAccountLocation",[user.city,user.country].filter(Boolean).join(", ")||"Profile location not set");const ledgerExpiry=pro.active?pro.expiresAt:images.freeResetAt;setText("ledgerCreditExpiry",ledgerExpiry?formatCreditDate(ledgerExpiry):"No expiry set");renderCreditHistory(account?.creditHistory);setValue("settingsEmail",email);setText("homeImageCredits",available);setText("homeVideoSeconds",videoSeconds);setText("homePlan",pro.active?(pro.planName||"Pro"):"Free");setText("homeExpiry",pro.active&&pro.expiresAt?formatExpiry(pro.expiresAt):"No active Pro plan");setText("creditsAvailable",available);setText("creditsPro",Number(images.pro||0));setText("creditsVideo",videoSeconds);setText("videoSecondsLarge",`${videoSeconds} seconds`);setText("sidePlan",pro.active?(pro.planName||"Pro"):"Free");setText("sideCredits",`${available} image credit${available===1?"":"s"}`);startCreditClock();updateLiveCreditStatus();window.obitrendUpdateAddTextProLock?.();window.obitrendUpdateImageCameraAccess?.();}
function formatExpiry(timestamp){const value=Number(timestamp);if(!Number.isFinite(value))return "Active Pro plan";const date=new Date(value<1e12?value*1000:value);if(Number.isNaN(date.getTime()))return "Active Pro plan";return `Expires ${date.toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})}`;}
function formatCreditDate(timestamp){const value=Number(timestamp);if(!Number.isFinite(value)||value<=0)return "No expiry set";const date=new Date(value<1e12?value*1000:value);if(Number.isNaN(date.getTime()))return "No expiry set";return date.toLocaleString(undefined,{day:"2-digit",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"});}
function renderCreditHistory(events){
  const list=$("obCreditHistoryList");
  const empty=$("obCreditLedgerEmpty");
  if(!list)return;
  const items=Array.isArray(events)?events.slice(0,20):[];
  list.replaceChildren();
  if(empty)empty.hidden=items.length>0;
  if(!items.length)return;
  const labels={
    free_credits_added:"Free credits added",
    purchase_credits_added:"Pro credits purchased",
    generation_deduction:"Image generation deduction",
    credit_refund:"Credit refunded"
  };
  for(const event of items){
    const row=document.createElement("article");row.className="ob-credit-history-row";
    const main=document.createElement("div");main.className="ob-credit-history-main";
    const title=document.createElement("strong");title.textContent=labels[event?.type]||"Credit update";
    const details=document.createElement("small");
    const parts=[event?.creditType==="pro"?"Pro wallet":"Free wallet",event?.at?formatCreditDate(event.at):"Time unavailable"];
    if(event?.plan)parts.push(String(event.plan));
    if(event?.expiresAt)parts.push("Expires/resets "+formatCreditDate(event.expiresAt));
    details.textContent=parts.join(" · ");
    main.append(title,details);
    const amountWrap=document.createElement("div");amountWrap.className="ob-credit-history-amount";
    const amount=document.createElement("strong");
    const delta=Math.trunc(Number(event?.delta)||0);
    amount.textContent=(delta>0?"+":"")+String(delta);
    if(delta<0)amount.classList.add("negative");
    const balance=document.createElement("small");balance.textContent="Balance: "+String(Math.max(0,Math.trunc(Number(event?.balance)||0)));
    amountWrap.append(amount,balance);row.append(main,amountWrap);list.append(row);
  }
}
function formatCreditCountdown(seconds){const value=Math.max(0,Math.floor(Number(seconds)||0));const days=Math.floor(value/86400);const hours=Math.floor((value%86400)/3600);const minutes=Math.floor((value%3600)/60);const secs=value%60;if(days>0)return `${days}d ${String(hours).padStart(2,"0")}h ${String(minutes).padStart(2,"0")}m ${String(secs).padStart(2,"0")}s remaining`;return `${String(hours).padStart(2,"0")}h ${String(minutes).padStart(2,"0")}m ${String(secs).padStart(2,"0")}s remaining`;}
function updateLiveCreditStatus(){const box=$("liveCreditStatus");if(!box)return;const images=account?.imageCredits||{},pro=account?.pro||{},video=account?.video||{};const proActive=pro.active===true;const proExhausted=pro.exhausted===true;const available=proActive?Number(images.pro||0):Math.max(0,Number(images.free||0));const videoSeconds=Math.max(0,Number(video.seconds||0));const expiry=proActive||proExhausted?Number(pro.expiresAt||0):Number(images.freeResetAt||0);const now=Math.floor(Date.now()/1000);const remaining=Math.max(0,expiry?expiry-now:0);const plan=proActive?"PRO":proExhausted?"PRO FINISHED":"FREE";const expiryLabel=proActive?"Pro plan expires":proExhausted?"Pro access ended":"Free credits reset";const imageEl=$("liveImageCredits"),videoEl=$("liveVideoCredits"),planEl=$("liveCreditPlan"),labelEl=$("liveCreditExpiryLabel"),expiryEl=$("liveCreditExpiry"),countdownEl=$("liveCreditCountdown"),messageEl=$("liveCreditMessage");if(imageEl)imageEl.textContent=String(available);if(videoEl)videoEl.textContent=`${videoSeconds}s`;if(planEl)planEl.textContent=plan;if(labelEl)labelEl.textContent=expiryLabel;if(expiryEl)expiryEl.textContent=expiry?formatCreditDate(expiry):"No expiry set";if(countdownEl)countdownEl.textContent=expiry?formatCreditCountdown(remaining):"No active timer";box.classList.toggle("credit-empty",available<=0);if(messageEl){if(available<=0){messageEl.textContent=proActive?"Your Pro image credits are finished. Renew Pro to continue.":"Your image credits are finished. Upgrade to continue creating."; }else if(proActive){messageEl.textContent=`${available} Pro image credit${available===1?"":"s"} available. Live balance and expiry timer update automatically.`;}else{messageEl.textContent=`${available} free image credit${available===1?"":"s"} available. They reset automatically at the date and time shown above.`;}}return {expiry,remaining};}
function startCreditClock(){if(creditClockTimer)return;creditClockTimer=setInterval(async()=>{const state=updateLiveCreditStatus();if(state?.expiry&&state.remaining<=0){await loadAccount();}},1000);updateLiveCreditStatus();}

function showAuth(){$("authScreen").classList.remove("hidden");$("dashboardScreen").classList.add("hidden");}
function showDashboard(){$("authScreen").classList.add("hidden");$("dashboardScreen").classList.remove("hidden");openPage("home");}
function getStoredNotifications(){try{const value=JSON.parse(localStorage.getItem("obitrend_notifications")||"[]");return Array.isArray(value)?value:[];}catch{return [];}}
function getNotificationsReadAt(){try{return Number(localStorage.getItem("obitrend_notifications_read_at")||0)||0;}catch{return 0;}}
function markNotificationsRead(){try{localStorage.setItem("obitrend_notifications_read_at",String(Date.now()));}catch{}}
function playNotificationAlert(){try{if("vibrate" in navigator)navigator.vibrate([180,90,180]);}catch{}try{const AudioContext=window.AudioContext||window.webkitAudioContext;if(!AudioContext)return;const context=new AudioContext();const oscillator=context.createOscillator();const gain=context.createGain();oscillator.type="sine";oscillator.frequency.setValueAtTime(880,context.currentTime);oscillator.frequency.setValueAtTime(660,context.currentTime+0.12);gain.gain.setValueAtTime(0.0001,context.currentTime);gain.gain.exponentialRampToValueAtTime(0.16,context.currentTime+0.015);gain.gain.exponentialRampToValueAtTime(0.0001,context.currentTime+0.32);oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+0.34);oscillator.addEventListener("ended",()=>{try{context.close();}catch{}});}catch{}}
function saveNotification(title,body){const item={id:Date.now().toString(36)+Math.random().toString(36).slice(2),title,body,time:new Date().toISOString()};const items=[item,...getStoredNotifications()].slice(0,30);try{localStorage.setItem("obitrend_notifications",JSON.stringify(items));}catch{}renderNotificationCenter();playNotificationAlert();return item;}
function renderNotificationCenter(){const list=$("obNotificationList"),dot=$("obNotificationDot");if(!list)return;const items=getStoredNotifications(),readAt=getNotificationsReadAt();list.innerHTML=items.length?items.map(item=>`<article class="ob-notification-item"><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.body)}</span><time>${new Date(item.time).toLocaleString()}</time></article>`).join(""):`<div class="ob-notification-empty">No notifications yet.</div>`;if(dot)dot.style.display=items.some(item=>new Date(item.time).getTime()>readAt)?"block":"none";}
function escapeHtml(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
async function ensureGenerationPushNotifications(){try{if(!session?.access_token||!("Notification" in window)||!("serviceWorker" in navigator)||!("PushManager" in window))return false;let permission=Notification.permission;if(permission==="default")permission=await Notification.requestPermission();if(permission!=="granted")return false;const registration=await navigator.serviceWorker.register("/obitrend-sw.js",{scope:"/"});const keyResponse=await fetch("/api/push-public-key",{headers:{Accept:"application/json",Authorization:`Bearer ${session.access_token}`},cache:"no-store"});const keyData=await keyResponse.json().catch(()=>({}));if(!keyResponse.ok||!keyData?.publicKey)return false;let subscription=await registration.pushManager.getSubscription();if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(keyData.publicKey)});const saveResponse=await fetch("/api/push-subscription",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:`Bearer ${session.access_token}`},body:JSON.stringify({subscription:subscription.toJSON()})});return saveResponse.ok;}catch(error){console.warn("OBITREND generation notification setup skipped:",error);return false;}}
let obAppLockTimer=null;
let obAppLocked=false;
function scheduleObAppLock(){clearTimeout(obAppLockTimer);obAppLockTimer=setTimeout(()=>{obAppLockTimer=null;lockObitrendApp();},5000);}
function lockObitrendApp(){if(obAppLocked||!session?.user?.id)return;obAppLocked=true;const state=obSecurityStorage();const overlay=$("obSecurityLockOverlay");if(!overlay)return;const bio=$("unlockBiometricLock"),voice=$("unlockVoiceLock");if(bio)bio.style.display=state.biometric?"":"none";if(voice)voice.style.display=state.voice?"":"none";if(!state.biometric&&!state.voice){obAppLocked=false;return;}obShowSecurityOverlay("OBITREND locked after you left the app. Unlock to continue.");}
function handleObAppVisibility(){if(!session?.user?.id)return;if(document.visibilityState==="hidden"){scheduleObAppLock();}else{clearTimeout(obAppLockTimer);obAppLockTimer=null;}}
function setupObAppLock(){document.addEventListener("visibilitychange",handleObAppVisibility);window.addEventListener("pagehide",()=>{if(session?.user?.id)scheduleObAppLock();});}

function openNotificationPanel(){const panel=$("obNotificationPanel"),button=$("obNotificationButton");if(!panel)return;panel.hidden=false;button?.setAttribute("aria-expanded","true");markNotificationsRead();renderNotificationCenter();}
function closeNotificationPanel(){const panel=$("obNotificationPanel"),button=$("obNotificationButton");if(panel)panel.hidden=true;button?.setAttribute("aria-expanded","false");}
function urlBase64ToUint8Array(base64String){const padding="=".repeat((4-base64String.length%4)%4);const base64=(base64String+padding).replace(/-/g,"+").replace(/_/g,"/");const raw=atob(base64);return Uint8Array.from([...raw].map(char=>char.charCodeAt(0)));}
async function enableObitrendNotifications(){if(!session?.access_token)return toast("Please sign in before enabling notifications.");if(!("Notification" in window)||!("serviceWorker" in navigator)||!("PushManager" in window))return toast("Push notifications are not supported by this browser.");const button=$("obEnableNotifications");if(button){button.disabled=true;button.textContent="Enabling…";}try{const permission=await Notification.requestPermission();if(permission!=="granted")throw new Error("Notification permission was not granted.");const registration=await navigator.serviceWorker.register("/obitrend-sw.js",{scope:"/"});const keyResponse=await fetch("/api/push-public-key",{headers:{Accept:"application/json",Authorization:`Bearer ${session.access_token}`},cache:"no-store"});const keyData=await keyResponse.json().catch(()=>({}));if(!keyResponse.ok||!keyData?.publicKey)throw new Error(keyData?.error||"Push notifications are not configured.");let subscription=await registration.pushManager.getSubscription();if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(keyData.publicKey)});const saveResponse=await fetch("/api/push-subscription",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:`Bearer ${session.access_token}`},body:JSON.stringify({subscription:subscription.toJSON()})});const saveData=await saveResponse.json().catch(()=>({}));if(!saveResponse.ok||!saveData?.success)throw new Error(saveData?.error||"Unable to save notification settings.");if(button){button.textContent="Notifications enabled ✓";}saveNotification("Notifications enabled","OBITREND can now alert you when supported generation jobs finish.");toast("Notifications enabled.");}catch(error){console.error("OBITREND notification setup error:",error);if(button){button.disabled=false;button.textContent="Enable notifications";}toast(error?.message||"Unable to enable notifications.");}}
async function setupNotifications(){renderNotificationCenter();$("obNotificationButton")?.addEventListener("click",()=>{const panel=$("obNotificationPanel");if(panel?.hidden)openNotificationPanel();else closeNotificationPanel();});$("obNotificationClose")?.addEventListener("click",closeNotificationPanel);$("obEnableNotifications")?.addEventListener("click",enableObitrendNotifications);document.addEventListener("click",event=>{const panel=$("obNotificationPanel"),button=$("obNotificationButton");if(panel&&!panel.hidden&&!panel.contains(event.target)&&button&&!button.contains(event.target))closeNotificationPanel();});if(session?.access_token&&"serviceWorker" in navigator&&"Notification" in window&&Notification.permission==="granted"){try{await navigator.serviceWorker.register("/obitrend-sw.js",{scope:"/"});}catch(error){console.warn("OBITREND service worker registration failed:",error);}}}
function openPage(page){const dashboard=$("dashboardScreen");if(dashboard){dashboard.classList.remove("hidden");dashboard.style.display="block";}window.scrollTo({top:0,behavior:"instant"});const requested=page||"home";if(requested==="create"&&!account?.pro?.active){toast("Create is available to Pro users only. Please upgrade your plan.");openPage("credits");return;}const target=requested;const valid=["home","create","gallery","video","credits","account","settings"];const safe=valid.includes(target)?target:"home";qsa(".page").forEach(el=>el.classList.remove("active-page"));const pageEl=$("page"+safe.charAt(0).toUpperCase()+safe.slice(1));if(pageEl)pageEl.classList.add("active-page");qsa(".nav-item").forEach(el=>el.classList.toggle("active",el.dataset.page===requested));qsa(".ob-icon-nav-item").forEach(el=>el.classList.toggle("active",el.dataset.page===requested));const titles={home:"AI Fashion Creator",create:"Create",gallery:"Gallery",video:"Video AI",credits:"Credits",account:"Account",settings:"Settings"};$("pageTitle")&&($("pageTitle").textContent=titles[requested]||titles.home);$("pageKicker")&&($("pageKicker").textContent=requested==="home"?"OBITREND":requested.toUpperCase());closeSidebar();if(requested==="gallery"){loadImageGallery();loadVideoGallery();}if((requested==="credits"||requested==="account")&&session?.access_token){loadAccount();}}document.getElementById("createBackBtn")?.addEventListener("click",()=>openPage("home"));document.getElementById("creditsBackBtn")?.addEventListener("click",()=>openPage("home"));document.getElementById("accountBackBtn")?.addEventListener("click",()=>{openPage("home");openSidebar();});document.getElementById("settingsBackBtn")?.addEventListener("click",()=>openPage("home"));
document.getElementById("galleryBackBtn")?.addEventListener("click",()=>openPage("home"));document.getElementById("obRefreshVideoGallery")?.addEventListener("click",loadVideoGallery);
document.getElementById("videoPageBackBtn")?.addEventListener("click",()=>openPage("home"));
function openSidebar(){const sidebar=$("sidebar"),overlay=$("overlay");if(sidebar)sidebar.classList.add("open");if(overlay){overlay.classList.add("open");overlay.style.display="block";overlay.style.pointerEvents="auto";}}function closeSidebar(){const sidebar=$("sidebar"),overlay=$("overlay");if(sidebar)sidebar.classList.remove("open");if(overlay){overlay.classList.remove("open");overlay.style.display="none";overlay.style.pointerEvents="none";}const dashboard=$("dashboardScreen");if(dashboard){dashboard.classList.remove("hidden");dashboard.style.display="block";}const active=document.querySelector(".page.active-page");if(!active){const home=$("pageHome");if(home)home.classList.add("active-page");}document.body.style.background="#08080b";}

/* =====================================================
   CONVERSATIONAL CREATIVE FLOW
===================================================== */
let sketchTimer=null;
function addUserMessage(text){const wrap=document.createElement("div");wrap.className="chat-card user-card";wrap.innerHTML=`<div class="chat-label">YOU</div><p></p>`;wrap.querySelector("p").textContent=text;$("chatMessages").appendChild(wrap);wrap.scrollIntoView({behavior:"smooth",block:"nearest"});}
function renderSketchDots(progress){const canvas=$("dotCanvas");if(!canvas)return;canvas.innerHTML="";const cols=11,rows=6,cx=5,cy=2.5;for(let y=0;y<rows;y++){for(let x=0;x<cols;x++){const d=Math.hypot((x-cx)/1.7,(y-cy)/1.15);const wave=(progress/100)*7;const active=d<1.15+wave*.18||((x+y*3+Math.floor(progress/8))%9===0&&d<3.5);const dot=document.createElement("i");dot.className=active?"dot active":"dot";dot.style.setProperty("--d",Math.min(d,4));dot.style.animationDelay=((x+y)%7)*45+"ms";canvas.appendChild(dot);}}}
let generationDotTimer=null;
function renderGenerationDots(progress=0){
  const field=$("generationDotField"); if(!field)return;
  const cols=15,rows=20;
  field.innerHTML="";
  const t=progress/100;
  const cx=7+Math.sin(t*8)*3.2;
  const cy=9+Math.cos(t*6)*4.2;
  for(let y=0;y<rows;y++){
    for(let x=0;x<cols;x++){
      const dx=(x-cx)/5.8,dy=(y-cy)/7.4;
      const d=Math.sqrt(dx*dx+dy*dy);
      const dot=document.createElement("i");
      dot.className="generation-dot";
      const strength=Math.max(0,1-d);
      const size=2.2+strength*3.5;
      dot.style.width=size+"px";
      dot.style.height=size+"px";
      dot.style.opacity=String(0.16+strength*0.72);
      dot.style.transform=`scale(${0.72+strength*0.55})`;
      dot.style.animationDelay=((x+y)%9)*38+"ms";
      field.appendChild(dot);
    }
  }
}

function getRequestedPoseCount(value){const text=String(value||"").toLowerCase();const match=text.match(/\\b(10|9|8|7|6|5|4|3|2|one|two|three|four|five|six|seven|eight|nine|ten)\\s*(?:(?:different|differently|distinct)\\s*(?:poses?|ways?|looks?|styles?)?|poses?|ways?|looks?)\\b/);if(!match)return 1;const words={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};return Math.min(Number(match[1])||words[match[1]]||1,10);}
function startSketch(){clearInterval(sketchTimer);return new Promise(resolve=>{const card=$("sketchCard"),pct=$("progressText");card.classList.remove("hidden");let progress=0;pct.textContent="0%";renderSketchDots(0);sketchTimer=setInterval(()=>{progress+=Math.floor(Math.random()*7)+3;if(progress>100)progress=100;pct.textContent=progress+"%";renderSketchDots(progress);if(progress>=100){clearInterval(sketchTimer);resolve();}},260);});}
async function getColorPromptInstructions(){const ids=[["Clothes / Top","obColorClothes"],["Trousers / Pants","obColorTrousers"],["Skirt","obColorSkirt"],["Shorts","obColorShorts"],["Dress / One-piece","obColorDress"],["Shoes","obColorShoes"],["Bag / Accessory","obColorBag"],["Object / Prop","obColorObject"],["Custom item","obColorCustom"]];return ids.map(([label,id])=>{const value=$(id)?.value?.trim();return value?label+": "+value:"";}).filter(Boolean);}
function setupColorPromptEngine(){const status=$("obColorStatus");qsa("#obColorSwatches button").forEach(button=>button.addEventListener("click",()=>{const color=button.dataset.color||button.textContent.trim();const target=prompt("Apply "+color+" to which item? Example: clothes, trousers, skirt, shorts, shoes, bag, object.","");if(!target)return;const n=target.toLowerCase();const id=n.includes("trouser")||n.includes("pant")?"obColorTrousers":n.includes("skirt")?"obColorSkirt":n.includes("short")?"obColorShorts":n.includes("dress")||n.includes("one-piece")?"obColorDress":n.includes("shoe")||n.includes("footwear")?"obColorShoes":n.includes("bag")||n.includes("accessory")?"obColorBag":n.includes("object")||n.includes("prop")?"obColorObject":n.includes("custom")?"obColorCustom":"obColorClothes";const input=$(id);if(input){input.value=color;input.dispatchEvent(new Event("input",{bubbles:true}));}if(status)status.textContent=color+" applied to "+(input?.previousElementSibling?.textContent||target)+"."; }));$("obColorReset")?.addEventListener("click",()=>{qsa("#obColorEngine input").forEach(i=>i.value="");if(status)status.textContent="Color instructions reset. The original/reference colors will be used.";});qsa("#obColorEngine input").forEach(i=>i.addEventListener("input",()=>{const count=getColorPromptInstructions().length;if(status)status.textContent=count+" color instruction"+(count===1?"":"s")+" ready for generation.";}));}
async function handleCreative(){
const file=$("garmentInput")?.files?.[0]||$("creativeGarmentInput")?.files?.[0]||null;
const hasFile=Boolean(file);
const mainPrompt=$("creativePrompt")?.value?.trim()||"Create a true-to-life professional fashion image.";
const extraPrompt=$("obExtraPrompt")?.value?.trim()||"";
const objectPrompt=$("obObjectPrompt")?.value?.trim()||"";
const model=$("obModel")?.value||"Woman",background=$("obBackground")?.value||"Luxury hotel",garmentColor=$("obGarmentColor")?.value||"Original garment color",trouserColor=$("obTrouserColor")?.value||"Original trouser color";
const promptParts=[mainPrompt];
if(extraPrompt)promptParts.push(`Additional user instructions: ${extraPrompt}`);
if(objectPrompt)promptParts.push(`Object prompt: ${objectPrompt}`);
if(model&&model!=="Woman")promptParts.push(`Model/body: ${model}.`);if(background&&background!=="Luxury hotel")promptParts.push(`Background/location: ${background}.`);if(garmentColor&&garmentColor!=="Original garment color")promptParts.push(`Garment color direction: ${garmentColor}.`);if(trouserColor&&trouserColor!=="Original trouser color")promptParts.push(`Trouser color direction: ${trouserColor}.`);
const propsSelection=$("obProps")?.value?.trim();
const cameraDetails=[["Lens",$("obCameraLens")?.value],["Angle",$("obCameraAngle")?.value],["Lighting",$("obCameraLighting")?.value],["Shot",$("obCameraShot")?.value]].filter(([,v])=>v);
if(propsSelection)promptParts.push(`Props: ${propsSelection}.`);
if(cameraDetails.length)promptParts.push("Camera controls: "+cameraDetails.map(([k,v])=>k+": "+v).join(", ")+".");
if(hasFile)promptParts.push("true-to-life professional fashion photography, full-body framing, realistic adult model, preserve uploaded garment design exactly.");
else promptParts.push("true-to-life professional photography, realistic proportions, natural lighting, detailed composition, follow the user's text instructions exactly.");
const prompt=promptParts.join(" ");
if(!session?.access_token)return toast("Please sign in before generating.");if(file&&file.size>10*1024*1024)return toast("Garment image is too large. Use an image under 10 MB.");
const availableCredits=account?.pro?.active?Number(account?.imageCredits?.pro||0):Math.max(0,Number(account?.imageCredits?.free||0));if(availableCredits<=0){toast("Your 2 free image credits are finished. If you want to keep creating photorealistic images with OBITREND, upgrade to Pro to continue.");openCreditOverlay();return;}ensureGenerationPushNotifications();
const button=$("generateCreativeBtn"),status=$("sketchStatus"),card=$("generationProgressCard"),percent=$("generationProgressPercent"),fill=$("generationProgressFill"),progressStatus=$("generationProgressStatus"),ready=$("generationReadyState"),stages=qsa(".generation-stage");
button.disabled=true;
let progressTimer=null;
const setProgress=(value,message,activeStage=-1)=>{if(percent)percent.textContent=`${value}%`;if(fill)fill.style.width=`${value}%`;if(progressStatus)progressStatus.textContent=message;stages.forEach((stage,index)=>{stage.classList.toggle("done",index<activeStage);stage.classList.toggle("active",index===activeStage);});};
const showProgress=()=>{card?.classList.remove("hidden");card?.classList.remove("generation-error");ready?.classList.add("hidden");const retry=$("generationRetryBtn");retry?.classList.add("hidden");const sketchPreview=$("generationSketchPreview");if(sketchPreview){sketchPreview.classList.remove("generation-result-preview");sketchPreview.setAttribute("aria-hidden","true");sketchPreview.innerHTML='<div id="generationDotField" class="generation-dot-field"></div>';sketchPreview.style.aspectRatio="4 / 5";}percent?.parentElement?.classList.remove("hidden");progressStatus?.classList.remove("hidden");setProgress(42,"Generating your image…",4);renderGenerationDots(42);clearInterval(progressTimer);clearInterval(generationDotTimer);let step=0;const steps=[[60,"Rendering your image…",4],[85,"Finalizing your image…",3],[96,"Almost ready…",2]];progressTimer=setInterval(()=>{if(step<steps.length){const s=steps[step++];setProgress(s[0],s[1],s[2]);renderGenerationDots(s[0]);}},1100);generationDotTimer=setInterval(()=>{const current=Number(percent?.textContent?.replace("%",""))||12;renderGenerationDots(current);},260);};
const finishProgress=()=>{clearInterval(progressTimer);clearInterval(generationDotTimer);renderGenerationDots(100);setProgress(100,"Image generation complete",7);ready?.classList.remove("hidden");};
const failProgress=(message)=>{clearInterval(progressTimer);clearInterval(generationDotTimer);card?.classList.add("generation-error");if(progressStatus)progressStatus.textContent=message;stages.forEach(s=>s.classList.remove("active"));const retry=$("generationRetryBtn");if(retry){retry.classList.remove("hidden");retry.onclick=()=>handleCreative();}if(percent?.parentElement)percent.parentElement.classList.add("hidden");};
async function prepareImageDataUrl(file){
  if(!file)return null;
  const MAX_DATA_URL_BYTES=3*1024*1024;
  if(file.size<=2.1*1024*1024){
    return await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(file);
    });
  }
  const sourceUrl=URL.createObjectURL(file);
  try{
    const image=await new Promise((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=reject;
      img.src=sourceUrl;
    });
    let scale=Math.min(1,2048/Math.max(image.naturalWidth||image.width,image.naturalHeight||image.height));
    for(let attempt=0;attempt<5;attempt+=1){
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round((image.naturalWidth||image.width)*scale));
      canvas.height=Math.max(1,Math.round((image.naturalHeight||image.height)*scale));
      const ctx=canvas.getContext("2d",{alpha:false});
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for(const quality of [0.82,0.76,0.70,0.64]){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",quality));
        if(blob&&blob.size<=MAX_DATA_URL_BYTES){
          return await new Promise((resolve,reject)=>{
            const reader=new FileReader();
            reader.onload=()=>resolve(reader.result);
            reader.onerror=reject;
            reader.readAsDataURL(blob);
          });
        }
      }
      scale*=0.78;
    }
    const finalCanvas=document.createElement("canvas");
    finalCanvas.width=Math.max(1,Math.round((image.naturalWidth||image.width)*scale));
    finalCanvas.height=Math.max(1,Math.round((image.naturalHeight||image.height)*scale));
    const finalCtx=finalCanvas.getContext("2d",{alpha:false});
    finalCtx.drawImage(image,0,0,finalCanvas.width,finalCanvas.height);
    return finalCanvas.toDataURL("image/jpeg",0.60);
  }finally{
    URL.revokeObjectURL(sourceUrl);
  }
}
try{showProgress();const preview=file?await prepareImageDataUrl(file):null;const monthly=Boolean(account?.pro?.active&&String(account?.pro?.planName||"").toUpperCase().includes("MONTHLY"));const colorInstructions=getColorPromptInstructions();
const garmentColorInput=$("obColorClothes")?.value?.trim()||"";
const clothingColors=garmentColorInput.split(/[,\\n]/).map(value=>value.trim()).filter(Boolean).slice(0,10);
const colorOutputCount=clothingColors.length>0?clothingColors.length:1;const poseSource=[mainPrompt,$("creativePromptSecondary")?.value?.trim()||""].filter(Boolean).join(" ");const requestedPoseCount=getRequestedPoseCount(poseSource);const generationOutputCount=requestedPoseCount>1?requestedPoseCount:colorOutputCount;
const colorPrompt=colorInstructions.length?"COLOR PROMPT ENGINE: "+colorInstructions.join(". ")+". Apply each requested color ONLY to its named item. Do not transfer colors between items. Preserve uploaded garment construction, pattern, logos, texture and details unless the user explicitly requested a color change.":"";
const payload={userId:session.user.id,prompt:colorPrompt?prompt+" "+colorPrompt:prompt,creativeDirection:colorPrompt?prompt+" "+colorPrompt:prompt,cameraStyle:selectedImageCamera,aspectRatio:selectedImageRatio,ratio:selectedImageRatio,stylePreset:selectedStylePreset,clothingPreservation:Boolean(file),"true-to-life":true,realCamera:true,garmentReference:Boolean(file),clothingColors,changeGarmentColor:clothingColors.length>0,changeClothingColor:clothingColors.length>0,allowGarmentColorChange:clothingColors.length>0,variantColorChange:clothingColors.length>0,imageCount:generationOutputCount,poseCount:requestedPoseCount,monthlyPro:monthly,monthlyProAccess:monthly,plan:account?.pro?.planName||null,planTier:account?.pro?.active?"pro":"free",automaticImageDetection:Boolean(file),detectedScene:uploadedImageAnalysis||null,extraPrompt,objectPrompt};if(file)payload.imageBase64=preview;if(status)status.textContent="Generating your image…";let response=null;
let queued=null;
let lastGenerationNetworkError=null;
for(let requestAttempt=0;requestAttempt<3;requestAttempt++){
  try{
    const freshSessionResult=await supabase.auth.getSession();
    const freshAccessToken=freshSessionResult?.data?.session?.access_token||session?.access_token||"";
    if(freshSessionResult?.data?.session)session=freshSessionResult.data.session;
    response=await fetch("/api/generate-background",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:`Bearer ${freshAccessToken}`},body:JSON.stringify(payload),cache:"no-store"});
    const raw=await response.text();
    let data={};try{data=raw?JSON.parse(raw):{}}catch{}
    if(!response.ok){
      const serverMessage=messageText(data?.error||data?.message);
      if((response.status===502||response.status===503||response.status===504)&&requestAttempt<2){
        await new Promise(resolve=>setTimeout(resolve,1200*(requestAttempt+1)));
        continue;
      }
      const generationError=new Error(serverMessage||`Generation failed (${response.status}).`);generationError.status=response.status;throw generationError;
    }
    queued=data;
    break;
  }catch(error){
    lastGenerationNetworkError=error;
    if(requestAttempt<2&&/failed to fetch|network|load failed|connection/i.test(String(error?.message||""))){
      await new Promise(resolve=>setTimeout(resolve,1200*(requestAttempt+1)));
      continue;
    }
    throw error;
  }
}
if(!queued){
  throw lastGenerationNetworkError||new Error("The generation service could not be reached. Please try again.");
}
const jobId=queued?.jobId;
if(!jobId)throw new Error("Generation could not be started.");
let job=null;
for(let attempt=0;attempt<180;attempt++){
  await new Promise(resolve=>setTimeout(resolve,attempt===0?800:2000));
  let statusResponse;
  try {
    const freshSessionResult=await supabase.auth.getSession();
    const freshAccessToken=freshSessionResult?.data?.session?.access_token||session?.access_token||"";
    if(freshSessionResult?.data?.session) session=freshSessionResult.data.session;
    statusResponse=await fetch(`/api/generation-status?jobId=${encodeURIComponent(jobId)}`,{headers:{Accept:"application/json",Authorization:`Bearer ${freshAccessToken}`},cache:"no-store"});
  } catch (networkError) {
    if(attempt<179){
      await new Promise(resolve=>setTimeout(resolve,Math.min(5000,1000+attempt*250)));
      continue;
    }
    throw new Error("Connection to the generation service was lost. Please try again.");
  }
  if(!statusResponse.ok){
    if(attempt<179)continue;
    const raw=await statusResponse.text();let data={};try{data=raw?JSON.parse(raw):{}}catch{}
    const statusError=new Error(messageText(data?.error||data?.message)||`Unable to check generation status (${statusResponse.status}).`);statusError.status=statusResponse.status;throw statusError;
  }
  const statusData=await statusResponse.json();
  job=statusData?.job;
  const p=Number(job?.progress);
  if(Number.isFinite(p)){
    const stage=p<16?0:p<30?1:p<44?2:p<58?3:p<72?4:p<86?5:6;
    const stageMessage=p<16?"Preparing your image…":p<30?"Generating your image…":p<44?"Building the scene…":p<58?"Rendering your image…":p<72?"Applying final details…":p<86?"Finalizing your image…":"Almost ready…";
    setProgress(Math.max(8,Math.min(96,p)),stageMessage,stage);
  }
  if(job?.status==="completed")break;
  if(job?.status==="failed")throw new Error(job?.error_message||"Image generation failed.");
}
if(!job||job.status!=="completed")throw new Error("Image generation timed out. Please try again.");
const resultImages=Array.isArray(job?.result?.images)&&job.result.images.length?job.result.images:[job?.result?.imageUrl].filter(Boolean);
const image=resultImages[0]||"";
if(!image)throw new Error("The image engine completed without returning an image.");
/* Use our authenticated image proxy instead of exposing a Supabase signed URL to the browser. */
const displayImage=image;
const displayObjectUrls=await Promise.all(resultImages.map(value=>authenticatedImageUrl(value)));const displayObjectUrl=displayObjectUrls[0];
finishProgress();
const generationPreview=$("generationSketchPreview");
if(generationPreview){
  generationPreview.classList.add("generation-result-preview");
  const oldResult=generationPreview.querySelector(".generation-result-image");
  if(oldResult)oldResult.remove();
  const resultImg=document.createElement("img");
  resultImg.className="generation-result-image";
  resultImg.alt="Generated OBITREND fashion image";
  resultImg.src=displayObjectUrl;
  generationPreview.replaceChildren(resultImg);
  generationPreview.setAttribute("aria-hidden","false");
  if(percent)percent.parentElement?.classList.add("hidden");
  if(progressStatus)progressStatus.classList.add("hidden");
  ready?.classList.add("hidden");
}
if(document.hidden&&"Notification" in window&&Notification.permission==="granted"){try{new Notification("OBITREND",{body:"Your fashion image is ready.",icon:"/icon-192.png",tag:`obitrend-generation-${jobId}`});}catch{}}const resultImage=$("creativeResultImage");if(resultImage){const frame=resultImage.parentElement;resultImage.src=displayObjectUrl;resultImage.dataset.generatedImage=image;if(frame){frame.style.display="grid";frame.style.gridTemplateColumns="1fr";frame.style.gap=resultImages.length>1?"12px":"0";frame.style.alignItems="start";frame.querySelectorAll(".creative-extra-result-image").forEach(node=>node.remove());displayObjectUrls.slice(1).forEach((url,index)=>{const extra=document.createElement("img");extra.className="creative-extra-result-image";extra.alt=`Generated OBITREND pose ${index+2}`;extra.src=url;frame.appendChild(extra);});}}window.obitrendLatestImage=displayObjectUrl;window.latestGeneratedImage=displayObjectUrl;window.generatedImageUrl=displayObjectUrl;window.lastGeneratedImage=displayObjectUrl;rememberGeneratedImageCache(displayImage);$("creativeResult").classList.remove("hidden");$("creativeResultStatus").textContent="Your OBITREND image is ready.";const promptDisplay=$("creativeResultPrompt");if(promptDisplay)promptDisplay.textContent=`Prompt: ${mainPrompt}`;$("downloadCreativeBtn").onclick=()=>downloadImage(image);const heroDownload=$("obDownloadHero");if(heroDownload){heroDownload.disabled=false;heroDownload.onclick=()=>downloadImage(image);}saveRecentCreation(image);saveNotification("Image ready","Your OBITREND fashion image has finished generating.");toast("Image generated successfully.");await loadAccount();
}catch(error){console.error("OBITREND creative generation error:",error);const userMessage=friendlyGenerationMessage(error);failProgress(userMessage);if(status)status.textContent=userMessage;toast(userMessage);await loadAccount();}finally{clearInterval(progressTimer);button.disabled=false;}}

function isUnifiedVideoPrompt(value){
  const text=String(value||"").toLowerCase();
  return /\b(video|videos|clip|clips|reel|reels|animate|animated|animation|motion|moving|move|cinematic video|music video)\b/.test(text)
    || /\b(?:5|10|15|20)\s*(?:-?\s*)?(?:sec|secs|second|seconds)\b/.test(text);
}
function unifiedVideoDuration(value){
  const match=String(value||"").toLowerCase().match(/\b(5|10|15|20)\s*(?:-?\s*)?(?:sec|secs|second|seconds)\b/);
  return match?Number(match[1]):5;
}
async function handleUnifiedPrompt(){
  const prompt=String($("creativePrompt")?.value||"").trim();
  const send=$("generateCreativeBtn");
  if(!prompt){
    toast("Type what you want to create first.");
    $("creativePrompt")?.focus();
    return;
  }
  if(send)send.disabled=true;
  try{
    // Create with AI is image generation only. Video generation remains
    // available through the dedicated Video AI section so users are never
    // unsure which generation mode the main prompt will use.
    await handleCreative();
  }finally{
    if(send)send.disabled=false;
  }
}

function openCreditOverlay(){const el=$("creditOverlay");if(!el)return;el.classList.remove("hidden");document.body.classList.add("credit-overlay-open");}
function closeCreditOverlay(){const el=$("creditOverlay");if(!el)return;el.classList.add("hidden");document.body.classList.remove("credit-overlay-open");}
function setupCreditOverlay(){const close=$("creditOverlayClose"),upgrade=$("creditOverlayUpgrade"),credits=$("creditOverlayCredits");close?.addEventListener("click",closeCreditOverlay);credits?.addEventListener("click",()=>{closeCreditOverlay();openPage("credits");});upgrade?.addEventListener("click",()=>{closeCreditOverlay();openPage("credits");});$("creditOverlay")?.addEventListener("click",e=>{if(e.target===e.currentTarget)closeCreditOverlay();});}
async function downloadImage(image){
  try{
    const response=await fetch(image,{
      headers:image?.startsWith("/api/generated-image")&&session?.access_token
        ? {Accept:"image/*",Authorization:`Bearer ${session.access_token}`}
        : {Accept:"image/*"},
      cache:"no-store"
    });
    if(!response.ok)throw new Error(response.status===401?"Your login session has expired. Please sign in again.":"Image download failed.");
    const blob=await response.blob();
    const objectUrl=URL.createObjectURL(blob);
    const a=document.createElement("a");
    a.href=objectUrl;
    a.download="OBITREND-fashion-campaign.png";
    a.style.display="none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(objectUrl),1500);
  }catch(error){
    console.error("OBITREND image download failed:",error);
    const a=document.createElement("a");
    a.href=image;
    a.download="OBITREND-fashion-campaign.png";
    a.rel="noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}
function getCurrentCreativeImage(){return $("creativeResultImage")?.dataset.generatedImage||$("creativeResultImage")?.src||window.obitrendLatestImage||window.latestGeneratedImage||"";}
function setupCreativeResultActions(){
  $("shareCreativeBtn")?.addEventListener("click",async()=>{
    const image=getCurrentCreativeImage(); if(!image){toast("No generated image to share.");return;}
    try{
      if(navigator.share){await navigator.share({title:"OBITREND Fashion Creation",text:"My OBITREND fashion creation",url:image});}
      else if(navigator.clipboard){await navigator.clipboard.writeText(image);toast("Image link copied.");}
      else toast("Sharing is not available on this device.");
    }catch(error){if(error?.name!=="AbortError")toast("Unable to share this image.");}
  });
  $("fullscreenCreativeBtn")?.addEventListener("click",async()=>{
    const frame=$("creativeResult")?.querySelector(".result-frame"),image=$("creativeResultImage");
    try{if(frame?.requestFullscreen){await frame.requestFullscreen();}else if(image?.webkitEnterFullscreen){image.webkitEnterFullscreen();}else toast("Fullscreen is not available on this device.");}
    catch(error){toast("Unable to open fullscreen.");}
  });
  $("deleteCreativeBtn")?.addEventListener("click",()=>{
    const image=getCurrentCreativeImage(); if(!image){toast("No generated image to delete.");return;}
    const result=$("creativeResult"); if(result)result.classList.add("hidden");
    const img=$("creativeResultImage"); if(img){img.removeAttribute("src");delete img.dataset.generatedImage;}
    window.obitrendLatestImage="";window.latestGeneratedImage="";window.generatedImageUrl="";window.lastGeneratedImage="";
    try{localStorage.removeItem("obitrend_latest_generated_image");localStorage.removeItem("obitrend_latest_image");}catch{}
    renderRecentCreations();toast("Creation deleted.");
  });
}

const obitrendImageObjectUrls=new Map();
async function authenticatedImageUrl(src){
  const value=String(src||"").trim();
  if(!value)return "";
  if(!value.startsWith("/api/generated-image"))return value;
  if(!session?.access_token)throw new Error("Please sign in to view your saved image.");
  if(obitrendImageObjectUrls.has(value))return obitrendImageObjectUrls.get(value);
  const response=await fetch(value,{headers:{Accept:"image/*",Authorization:`Bearer ${session.access_token}`},cache:"no-store"});
  if(!response.ok)throw new Error(response.status===401?"Your login session has expired. Please sign in again.":"Unable to load the saved image.");
  const blob=await response.blob();
  const objectUrl=URL.createObjectURL(blob);
  obitrendImageObjectUrls.set(value,objectUrl);
  return objectUrl;
}
async function setAuthenticatedImage(element,src,fallbackSrc=""){
  if(!element||!src)return;
  element.classList.add("ob-image-loading");
  element.classList.remove("ob-image-ready","ob-image-error");
  element.dataset.sourceImage=src;
  if(fallbackSrc)element.dataset.fallbackImage=fallbackSrc;
  element.alt="Loading OBITREND creation";
  let fallbackTried=false;
  const showError=()=>{
    element.classList.remove("ob-image-loading","ob-image-ready");
    element.classList.add("ob-image-error");
    element.alt="OBITREND image unavailable — tap to retry";
  };
  const tryFallback=async()=>{
    const fallback=String(fallbackSrc||element.dataset.fallbackImage||"").trim();
    if(fallbackTried||!fallback||fallback===src)return false;
    fallbackTried=true;
    try{
      const fallbackUrl=await authenticatedImageUrl(fallback);
      element.onload=()=>{element.classList.remove("ob-image-loading","ob-image-error");element.classList.add("ob-image-ready");};
      element.onerror=showError;
      element.src=fallbackUrl;
      return true;
    }catch(error){
      console.error("OBITREND image fallback failed:",error);
      return false;
    }
  };
  try{
    const url=await authenticatedImageUrl(src);
    element.onload=()=>{element.classList.remove("ob-image-loading","ob-image-error");element.classList.add("ob-image-ready");};
    element.onerror=async()=>{
      if(!(await tryFallback()))showError();
    };
    element.src=url;
  }catch(error){
    console.error("OBITREND image display failed:",error);
    if(!(await tryFallback()))showError();
  }
}
let libraryImages=[];
let libraryVideos=[];
let libraryTab="suggested";
let libraryQuery="";
let libraryViewMode="grid";
let librarySelectionMode=false;
let librarySelectedItems=new Set();
let libraryDeletedItems=new Set();

function libraryDate(value){
  if(!value)return "Today";
  const d=new Date(value);
  if(Number.isNaN(d.getTime()))return "Today";
  const now=new Date();
  if(d.toDateString()===now.toDateString())return "Today";
  return d.toLocaleDateString(undefined,{month:"long",day:"numeric"});
}
function libraryImageTitle(item,index){
  const path=String(item?.storagePath||item?.id||"");
  const name=path.split("/").pop()||"Generated Image";
  return name.replace(/\.(png|jpe?g|webp)$/i,"")||("Generated Image "+(index+1));
}
function libraryRender(){
  const list=$("obLibraryList");
  if(!list)return;
  const q=libraryQuery.trim().toLowerCase();
  qsa(".ob-library-tab").forEach(tab=>tab.classList.toggle("active",tab.dataset.libraryTab===libraryTab || (libraryTab==="videos"&&tab.dataset.libraryTab==="folders")));
  list.classList.toggle("ob-library-grid-mode",libraryViewMode==="grid");
  list.classList.toggle("ob-library-list-mode",libraryViewMode==="list");
  list.classList.toggle("ob-library-selection-mode",librarySelectionMode);

  if(libraryTab==="favorites"){
    list.innerHTML='<div class="ob-library-empty">No favorites yet.</div>';
    return;
  }
  if(libraryTab==="folders"){
    list.innerHTML='<div class="ob-library-folder-row" data-library-folder="images"><span class="ob-library-folder-icon">🖼️</span><div class="ob-library-copy"><span class="ob-library-title">Images</span><span class="ob-library-date">'+libraryImages.length+' saved image'+(libraryImages.length===1?"":"s")+'</span></div></div><div class="ob-library-folder-row" data-library-folder="videos"><span class="ob-library-folder-icon">🎬</span><div class="ob-library-copy"><span class="ob-library-title">Videos</span><span class="ob-library-date">'+libraryVideos.length+' saved video'+(libraryVideos.length===1?"":"s")+'</span></div></div>';
    qsa("[data-library-folder]",list).forEach(row=>row.addEventListener("click",()=>{
      libraryTab=row.dataset.libraryFolder==="images"?"images":"videos";
      libraryQuery="";
      const input=$("obLibrarySearch");if(input)input.value="";
      libraryRender();
    }));
    return;
  }
  if(libraryTab==="deleted"){
    list.innerHTML='<div class="ob-library-empty">'+(libraryDeletedItems.size?"Deleted items are shown here.":"No deleted items yet.")+'</div>';
    return;
  }

  const rows=[];
  if(libraryTab==="suggested"||libraryTab==="images"){
    libraryImages.forEach((item,i)=>{
      const id=String(item?.id||item?.storagePath||item?.imageUrl||i);
      if(libraryDeletedItems.has(id))return;
      const title=libraryImageTitle(item,i);
      if(q&&!title.toLowerCase().includes(q))return;
      const src=String(item?.proxyUrl||item?.imageUrl||"");
      if(!src)return;
      rows.push({kind:"image",title,date:libraryDate(item?.createdAt),src,index:i,id});
    });
  }
  if(libraryTab==="suggested"||libraryTab==="videos"){
    libraryVideos.forEach((item,i)=>{
      const id=String(item?.id||item?.videoUrl||i);
      if(libraryDeletedItems.has(id))return;
      const title=(Number(item?.duration)||0)+"s AI Video";
      if(q&&!title.toLowerCase().includes(q))return;
      const src=String(item?.videoUrl||"");
      if(!src)return;
      rows.push({kind:"video",title,date:libraryDate(item?.completedAt||item?.createdAt),src,index:i,id});
    });
  }
  if(!rows.length){
    list.innerHTML='<div class="ob-library-empty">'+(libraryTab==="images"?"No saved images yet.":libraryTab==="videos"?"No saved videos yet.":"No library items found.")+'</div>';
    return;
  }

  list.innerHTML=rows.map(row=>row.kind==="image"
    ? '<article class="ob-library-row" data-library-kind="image" data-library-index="'+row.index+'" data-library-id="'+escapeHtml(row.id)+'"><span class="ob-library-select-mark" aria-hidden="true">✓</span><img class="ob-library-thumb" data-library-src="'+escapeHtml(row.src)+'" alt="Saved image" loading="lazy"><div class="ob-library-copy"><span class="ob-library-title">'+escapeHtml(row.title)+'</span><span class="ob-library-date">'+escapeHtml(row.date)+'</span></div></article>'
    : '<article class="ob-library-row" data-library-kind="video" data-library-index="'+row.index+'" data-library-id="'+escapeHtml(row.id)+'"><span class="ob-library-select-mark" aria-hidden="true">✓</span><video class="ob-library-video-thumb" src="'+escapeHtml(row.src)+'" muted playsinline preload="metadata"></video><div class="ob-library-copy"><span class="ob-library-title">'+escapeHtml(row.title)+'</span><span class="ob-library-date">'+escapeHtml(row.date)+'</span></div></article>'
  ).join("");

  qsa(".ob-library-row",list).forEach(row=>{
    const id=row.dataset.libraryId||"";
    if(librarySelectedItems.has(id))row.classList.add("selected");
    row.addEventListener("click",async()=>{
      if(librarySelectionMode){
        if(librarySelectedItems.has(id))librarySelectedItems.delete(id);
        else librarySelectedItems.add(id);
        row.classList.toggle("selected",librarySelectedItems.has(id));
        return;
      }
      if(row.dataset.libraryKind==="video"){
        const video=row.querySelector("video");
        if(video){video.controls=true;video.muted=false;video.play().catch(()=>{});}
        return;
      }
      const img=row.querySelector("img");
      const thumbnailSrc=img?.currentSrc||img?.src||"";
      const src=img?.dataset.librarySrc||thumbnailSrc||"";
      if(!src)return;
      const preview=$("obGalleryImagePreview"),previewImage=$("obGalleryPreviewImage");
      if(preview&&previewImage){
        if(thumbnailSrc)previewImage.src=thumbnailSrc;
        await setAuthenticatedImage(previewImage,src,thumbnailSrc);
        preview.classList.remove("hidden");
      }
      window.obitrendLatestImage=src;window.latestGeneratedImage=src;window.generatedImageUrl=src;window.lastGeneratedImage=src;
      rememberGeneratedImageCache(src);
      const resultImage=$("creativeResultImage");
      if(resultImage){await setAuthenticatedImage(resultImage,src,"");resultImage.dataset.generatedImage=src;}
      const result=$("creativeResult");if(result)result.classList.remove("hidden");
      const download=$("downloadCreativeBtn");if(download)download.onclick=()=>downloadImage(src);
    });
    const img=row.querySelector("img");
    if(img)setAuthenticatedImage(img,img.dataset.librarySrc,"");
  });
}
async function loadImageGallery(){
  const list=$("obLibraryList");
  if(!list||!session?.access_token)return;
  list.innerHTML='<div class="ob-library-loading">Loading Library…</div>';
  try{
    const response=await fetch("/api/image-gallery",{headers:{Accept:"application/json",Authorization:`Bearer ${session.access_token}`},cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data?.success!==true)throw new Error(messageText(data?.error)||"Unable to load your saved images.");
    libraryImages=Array.isArray(data.images)?data.images:[];
  }catch(error){
    console.error("OBITREND image gallery:",error);
    libraryImages=[];
  }
  await loadVideoGallery();
  libraryRender();
}
function rememberGeneratedImageCache(image){
  const value=String(image||"");
  const keys=["obitrend_latest_generated_image","obitrend_latest_image"];
  // Only small remote URLs are suitable for localStorage. Base64/blob images
  // stay in memory for the current Studio session and in the server gallery.
  if((value.startsWith("https://")||value.startsWith("http://"))&&value.length<128*1024){
    try{for(const key of keys)localStorage.setItem(key,value);}catch{}
  }else{
    try{for(const key of keys)localStorage.removeItem(key);}catch{}
  }
}
function saveRecentCreation(image){
  // Do not cache image data in localStorage; the authenticated server gallery
  // is the durable history and avoids exhausting the browser's storage quota.
  if(session?.access_token)loadImageGallery();
}
function renderRecentCreations(serverItems=null){
  if(Array.isArray(serverItems))libraryImages=serverItems;
  libraryRender();
}
async function loadVideoGallery(){
  try{
    const response=await fetch("/api/video-gallery",{headers:{Accept:"application/json",Authorization:`Bearer ${session?.access_token||""}`},cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||data?.success!==true)throw new Error(messageText(data?.error)||"Unable to load your saved videos.");
    libraryVideos=Array.isArray(data.videos)?data.videos:[];
  }catch(error){
    console.error("OBITREND video gallery:",error);
    libraryVideos=[];
  }
  libraryRender();
}
window.obitrendRefreshVideoGallery=loadVideoGallery;

function setupLibraryGallery(){
  qsa(".ob-library-tab").forEach(tab=>{
    if(tab.dataset.libraryBound==="true")return;
    tab.dataset.libraryBound="true";
    tab.addEventListener("click",()=>{libraryTab=tab.dataset.libraryTab||"suggested";libraryRender();});
  });
  const search=$("obLibrarySearch");
  search?.addEventListener("input",()=>{libraryQuery=search.value||"";libraryRender();});

  const menuPanel=$("obLibraryMenuPanel");
  const libraryMenu=$("obLibraryMenu");
  const closeLibraryMenu=()=>{
    menuPanel?.classList.remove("open");
    libraryMenu?.setAttribute("aria-expanded","false");
  };
  const openLibraryMenu=()=>{
    menuPanel?.classList.add("open");
    libraryMenu?.setAttribute("aria-expanded","true");
  };
  const syncLibraryMenuState=()=>{
    qsa("[data-library-menu-action]",menuPanel||document).forEach(button=>{
      const check=button.querySelector(".ob-library-menu-check");
      if(check)check.textContent=(button.dataset.libraryMenuAction===libraryViewMode)?"✓":"";
    });
  };

  libraryMenu?.setAttribute("aria-expanded","false");
  syncLibraryMenuState();
  libraryMenu?.addEventListener("click",(event)=>{
    event.preventDefault();
    event.stopPropagation();
    if(menuPanel?.classList.contains("open"))closeLibraryMenu();
    else openLibraryMenu();
  });
  libraryMenu?.addEventListener("pointerup",(event)=>{
    if(event.pointerType==="touch"){
      event.preventDefault();
      event.stopPropagation();
    }
  });
  menuPanel?.addEventListener("click",(event)=>{
    if(event.target===menuPanel)closeLibraryMenu();
  });
  qsa("[data-library-menu-action]",menuPanel||document).forEach(button=>{
    button.addEventListener("click",()=>{
      const action=button.dataset.libraryMenuAction;
      if(action==="select"){
        librarySelectionMode=!librarySelectionMode;
        if(!librarySelectionMode)librarySelectedItems.clear();
      }else if(action==="grid"){
        libraryViewMode="grid";
        librarySelectionMode=false;
        librarySelectedItems.clear();
      }else if(action==="list"){
        libraryViewMode="list";
        librarySelectionMode=false;
        librarySelectedItems.clear();
      }else if(action==="deleted"){
        libraryTab="deleted";
        librarySelectionMode=false;
        librarySelectedItems.clear();
        libraryQuery="";
        if(search)search.value="";
      }
      closeLibraryMenu();
      syncLibraryMenuState();
      libraryRender();
    });
  });
  document.addEventListener("click",(event)=>{
    if(!menuPanel?.classList.contains("open"))return;
    if(menuPanel.contains(event.target)||event.target===libraryMenu)return;
    closeLibraryMenu();
  });
  document.addEventListener("keydown",(event)=>{
    if(event.key==="Escape")closeLibraryMenu();
  });

  $("obLibraryAdd")?.addEventListener("click",()=>{$("garmentInput")?.click();});
}

function setupGalleryImagePreview(){const preview=$("obGalleryImagePreview"),close=$("obGalleryPreviewClose"),download=$("obGalleryPreviewDownload");if(!preview)return;const closePreview=()=>{preview.classList.add("hidden");const image=$("obGalleryPreviewImage");if(image)image.removeAttribute("src");};close?.addEventListener("click",closePreview);download?.addEventListener("click",()=>{const src=$("obGalleryPreviewImage")?.src;if(src)downloadImage(src);});preview.addEventListener("click",event=>{if(event.target===preview)closePreview();});document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!preview.classList.contains("hidden"))closePreview();});}
function getClientAllowedCameras(plan){
  const p=String(plan||"").toUpperCase();
  if(p==="PRO_4_DAY")return ["Canon EOS R5 Mark II"];
  if(p==="PRO_8_DAY")return ["Nikon Z8"];
  if(p==="PRO_14_DAY")return ["Fujifilm GFX 100S II"];
  if(p==="PRO_MONTHLY"||p==="PRO_WEEKLY")return ["Canon EOS R5 Mark II","Fujifilm GFX 100S II","Nikon Z8"];
  return [];
}
function updateImageCameraAccess(){
  const plan=String(account?.pro?.plan||"").toUpperCase();
  const active=account?.pro?.active===true;
  const allowed=getClientAllowedCameras(plan);
  qsa("[data-camera-style]").forEach(card=>{
    const camera=card.dataset.cameraStyle||"";
    const canUse=active&&allowed.some(x=>x.toLowerCase()===camera.toLowerCase());
    card.classList.toggle("camera-locked",!canUse);
    card.setAttribute("aria-disabled",String(!canUse));
    card.title=canUse?(camera+" — available with "+(account?.pro?.planName||"your Pro plan")):("🔒 "+camera+" is locked for your current plan.");
    const lock=card.querySelector("i");
    if(lock)lock.textContent=canUse?"✓":"🔒";
  });
  const selectedAllowed=selectedImageCamera==="AI Smart Camera"||allowed.some(x=>x.toLowerCase()===String(selectedImageCamera).toLowerCase());
  if(!selectedAllowed)selectedImageCamera="AI Smart Camera";
}
window.obitrendUpdateImageCameraAccess=updateImageCameraAccess;
function setupImageCamera(){
  const selectCamera=(card)=>{
    if(!card)return;
    updateImageCameraAccess();
    const camera=card.dataset.cameraStyle||"";
    const allowed=getClientAllowedCameras(account?.pro?.plan);
    const canUse=account?.pro?.active===true&&allowed.some(x=>x.toLowerCase()===camera.toLowerCase());
    if(!canUse){
      toast(account?.pro?.active?("🔒 "+camera+" is not included in your current Pro plan."):"🔒 Camera Style requires a Pro payment.");
      openPage("credits");
      return;
    }
    qsa("[data-camera-style]").forEach(x=>x.classList.remove("selected"));
    card.classList.add("selected");
    selectedImageCamera=camera||"AI Smart Camera";
    toast(selectedImageCamera+" selected.");
  };
  qsa("[data-camera-style]").forEach(card=>{
    if(card.dataset.cameraBound==="true")return;
    card.dataset.cameraBound="true";
    card.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();selectCamera(card);});
  });
  document.addEventListener("click",event=>{
    const card=event.target.closest?.("[data-camera-style]");
    if(!card)return;
    if(card.dataset.cameraBound==="true")return;
    selectCamera(card);
  },true);
  updateImageCameraAccess();
}

function setupCreative(){const input=$("garmentInput"),creativeInput=$("creativeGarmentInput"),name=$("garmentName"),button=$("generateCreativeBtn");if(!input&&!creativeInput)return;
const setupConversationalUpload=()=>{
  if(!creativeInput||creativeInput.dataset.bound==="true")return;
  creativeInput.dataset.bound="true";
  creativeInput.addEventListener("change",()=>{
    const file=creativeInput.files?.[0];
    const pageName=document.querySelector("#pageCreate #garmentName");
    if(pageName)pageName.textContent=file?.name||"No garment selected";
    const promptOnly=$("promptOnlyBtn");
    if(promptOnly&&file)promptOnly.classList.remove("active");
  });
};
setupConversationalUpload();
$("promptOnlyBtn")?.addEventListener("click",()=>{
  const promptOnly=$("promptOnlyBtn"),creativeInput=$("creativeGarmentInput");
  if(creativeInput)creativeInput.value="";
  const pageName=document.querySelector("#pageCreate #garmentName");
  if(pageName)pageName.textContent="No garment selected";
  promptOnly.classList.add("active");
});
const handleUploadedFile=async()=>{const file=input.files?.[0];uploadedImageAnalysis=null;if(!file)return;if(name)name.textContent=file.name||"image.jpg";const size=$("dashboardImageSize");if(size)size.textContent=(file.size/(1024*1024)).toFixed(1)+" MB";const preview=$("dashboardGarmentPreview");if(preview){try{if(preview.dataset.objectUrl)URL.revokeObjectURL(preview.dataset.objectUrl);}catch(_){}const objectUrl=URL.createObjectURL(file);preview.dataset.objectUrl=objectUrl;preview.src=objectUrl;preview.style.display="block";preview.style.visibility="visible";}const badge=$("dashboardImageBadge");if(badge)badge.innerHTML="Uploading image… <i>◌</i>";toast("Image selected. Preparing your upload…");try{const reader=new FileReader();const readerResult=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error||new Error("Unable to read image"));reader.readAsDataURL(file);});if(typeof readerResult!=="string"||!readerResult.startsWith("data:image/"))throw new Error("Unsupported image format");input.dataset.preview=readerResult;try{const response=await fetch("/api/analyze-image",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:`Bearer ${session?.access_token||""}`},body:JSON.stringify({imageBase64:readerResult})});const data=await response.json().catch(()=>({}));if(response.ok&&data?.success){uploadedImageAnalysis=data.analysis||null;input.dataset.analysis=JSON.stringify(uploadedImageAnalysis);const labels=[uploadedImageAnalysis.primarySubject,uploadedImageAnalysis.sceneType,...(uploadedImageAnalysis.vehicles||[]).slice(0,2),...(uploadedImageAnalysis.properties||[]).slice(0,2),...(uploadedImageAnalysis.objects||[]).slice(0,3)].filter(Boolean);if(badge)badge.innerHTML=`AI Detected: ${labels.slice(0,4).join(" · ")} <i>✓</i>`;toast("Image uploaded successfully.");}else{if(badge)badge.innerHTML="Uploaded Image <i>✓</i>";console.warn("OBITREND image detection:",data?.error||"Detection unavailable");toast("Image uploaded successfully.");}}catch(error){if(badge)badge.innerHTML="Uploaded Image <i>✓</i>";console.warn("OBITREND image detection failed:",error);toast("Image uploaded successfully.");}}catch(error){if(badge)badge.innerHTML="Upload failed <i>!</i>";console.error("OBITREND image upload failed:",error);toast(error?.message||"Unable to upload this image.");}};if(input){input.addEventListener("change",handleUploadedFile);input.addEventListener("input",handleUploadedFile);}
/* OBITREND creation-tool selector engine: uses the existing prompt workflow. */
(function setupObCreationTools(){
  const toolData={
    model:{
      title:"Model",
      groups:[
        ["Model",["Man","Woman","Adult man","Adult woman"]],
        ["Pose",["Standing fashion pose","Walking fashion pose","Seated fashion pose","Editorial pose"]],
        ["Body style",["Slim","Athletic","Curvy","Plus-size"]]
      ]
    },
    background:{
      title:"Background",
      groups:[
        ["Location",["Luxury hotel","Beach resort","City street","Professional studio","Restaurant","Airport"]],
        ["Scene",["Daytime","Golden hour","Night","Indoor premium setting"]]
      ]
    },
    clothing:{
      title:"Clothing",
      groups:[
        ["Garment",["Preserve uploaded garment exactly","Dress","Top","Shirt","Jacket","Trousers","Skirt"]],
        ["Color",["Original garment color","Black","White","Red","Navy blue","Brown","Gold","Pink"]],
        ["Style",["Luxury","Editorial","Streetwear","Casual","Evening","Professional"]]
      ]
    },
    props:{
      title:"Props",
      groups:[
        ["Object",["Car","G-Wagon","Handbag","Furniture","Product","Flowers","Sunglasses","No props"]],
        ["Placement",["Naturally beside model","Held by model","Background only"]]
      ]
    },
    camera:{
      title:"Camera",
      groups:[
        ["Camera",["AI Smart Camera","Canon EOS R5 Mark II","Fujifilm GFX 100S II","Nikon Z8"]],
        ["Lens",["35mm","50mm","85mm","105mm"]],
        ["Angle",["Eye-level","Low angle","High angle","Three-quarter angle"]],
        ["Lighting",["Natural professional lighting","Studio lighting","Golden-hour lighting","Editorial lighting"]],
        ["Shot",["Full-body fashion campaign","Medium fashion portrait","Three-quarter fashion shot","Close-up fashion portrait"]]
      ]
    }
  };
  const state={};
  const prompt=$("creativePromptSecondary");
  function ensureModal(){
    let modal=$("obCreationToolModal");
    if(modal)return modal;
    modal=document.createElement("div");
    modal.id="obCreationToolModal";
    modal.className="ob-tool-modal hidden";
    modal.innerHTML='<div class="ob-tool-modal-backdrop" data-close="1"></div><div class="ob-tool-modal-card" role="dialog" aria-modal="true"><div class="ob-tool-modal-head"><strong></strong><button type="button" data-close="1" aria-label="Close">×</button></div><div class="ob-tool-modal-body"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener("click",e=>{
      if(e.target.dataset.close)return modal.classList.add("hidden");
      const option=e.target.closest("[data-tool-option]");
      if(!option)return;
      const tool=modal.dataset.tool, group=option.dataset.group, value=option.dataset.toolOption;
      state[tool]??={};
      state[tool][group]=value;
      modal.querySelectorAll('[data-tool-option]').forEach(x=>x.classList.toggle("selected",x===option));
      const idMap={model:"obModel",background:"obBackground",clothing:"obGarmentColor",props:"obProps",camera:"obCameraLens"};
      if(idMap[tool])$(idMap[tool]).value=value;
      if(tool==="camera"){
        const ids={Camera:"obCameraLens",Lens:"obCameraLens",Angle:"obCameraAngle",Lighting:"obCameraLighting",Shot:"obCameraShot"};
        if(ids[group])$(ids[group]).value=value;
        if(group==="Camera")selectedImageCamera=value;
      }
      if(tool==="model"&&group==="Model")$("obModel").value=value;
      if(tool==="background"&&group==="Location")$("obBackground").value=value;
      if(tool==="clothing"&&group==="Color")$("obGarmentColor").value=value;
      if(tool==="props"&&group==="Object")$("obProps").value=value;
      const parts=[];
      for(const [g,v] of Object.entries(state[tool]||{}))parts.push(g+": "+v);
      const prefix=tool[0].toUpperCase()+tool.slice(1)+" selection: ";
      if(prompt){
        const existing=prompt.value.split("\n").filter(Boolean).filter(x=>!x.startsWith(prefix));
        existing.push(prefix+parts.join(", "));
        prompt.value=existing.join("\n");
        prompt.dispatchEvent(new Event("input",{bubbles:true}));
      }
    });
    return modal;
  }
  function openTool(tool){
    const data=toolData[tool]; if(!data)return;
    const modal=ensureModal(); modal.dataset.tool=tool;
    modal.querySelector(".ob-tool-modal-head strong").textContent=data.title;
    const body=modal.querySelector(".ob-tool-modal-body"); body.innerHTML="";
    for(const [group,options] of data.groups){
      const section=document.createElement("section");
      section.className="ob-tool-modal-group";
      section.innerHTML="<b>"+group+"</b><div class='ob-tool-modal-options'></div>";
      const wrap=section.querySelector(".ob-tool-modal-options");
      for(const value of options){
        const button=document.createElement("button");
        button.type="button"; button.dataset.toolOption=value; button.dataset.group=group; button.textContent=value;
        if(state[tool]?.[group]===value)button.classList.add("selected");
        wrap.appendChild(button);
      }
      body.appendChild(section);
    }
    modal.classList.remove("hidden");
  }
  qsa(".ob-tool-icon[data-tool]").forEach(button=>{
    button.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();openTool(button.dataset.tool);});
  });
  window.obitrendOpenCreationTool=openTool;
})();

const homeGarmentInput=$("garmentInput");
const startHomeImageFlow=()=>{document.querySelector(".ob-upload-line")?.scrollIntoView?.({behavior:"smooth",block:"center"});homeGarmentInput?.click();};
$("obHomeStartCreating")?.addEventListener("click",startHomeImageFlow);
$("obHomeUploadShortcut")?.addEventListener("click",startHomeImageFlow);
$("obHomeVideoShortcut")?.addEventListener("click",()=>{if(typeof openVideoStudio==="function")openVideoStudio();else toast("Video studio is still loading. Try again in a moment.");});
$("obHomeGalleryShortcut")?.addEventListener("click",()=>openPage("gallery"));
qsa(".ob-home-style-card[data-home-prompt]").forEach(card=>card.addEventListener("click",()=>{
  const prompt=$("creativePrompt");
  if(!prompt)return;
  prompt.value=card.dataset.homePrompt||"";
  prompt.dispatchEvent(new Event("input",{bubbles:true}));
  prompt.scrollIntoView({behavior:"smooth",block:"center"});
  prompt.focus({preventScroll:true});
  toast("Style added to your campaign prompt. Add your clothing photo and adjust the details.");
}));
qsa(".ob-chip").forEach(b=>b.addEventListener("click",()=>{const p=b.closest(".ob-ai")?.querySelector("textarea")||$("creativePromptSecondary");if(p){p.value=b.dataset.prompt||"";p.dispatchEvent(new Event("input",{bubbles:true}));p.focus();}}));qsa(".prompt-suggestion").forEach(b=>b.addEventListener("click",(e)=>{e.preventDefault();e.stopPropagation();const p=$("creativePrompt");if(!p)return;const value=b.dataset.prompt||b.textContent.trim();p.value=value;p.dispatchEvent(new Event("input",{bubbles:true}));p.focus();}));
const addTextButton=$("obAddTextPrompt"),extraPromptWrap=$("obExtraPromptWrap"),extraPrompt=$("obExtraPrompt"),extraPromptCount=$("obExtraPromptCount"),clearExtraPrompt=$("obClearExtraPrompt");
const objectPrompt=$("obObjectPrompt"),clearObjectPrompt=$("obClearObjectPrompt");
qsa(".ob-object-chip").forEach(b=>b.addEventListener("click",()=>{
  if(objectPrompt){
    const value=b.dataset.objectPrompt||"";
    objectPrompt.value=objectPrompt.value.trim()?objectPrompt.value.trim()+" "+value:value;
    objectPrompt.dispatchEvent(new Event("input",{bubbles:true}));
    objectPrompt.focus();
  }
}));
clearObjectPrompt?.addEventListener("click",()=>{if(objectPrompt)objectPrompt.value="";});
const isMonthlyProUser=()=>Boolean(account?.pro?.active&&String(account?.pro?.plan||account?.pro?.planName||"").toUpperCase().includes("MONTHLY"));
const updateAddTextProLock=()=>{
  const monthly=isMonthlyProUser();
  if(addTextButton){
    addTextButton.classList.toggle("monthly-pro-locked",!monthly);
    addTextButton.setAttribute("aria-disabled",String(!monthly));
    addTextButton.title=monthly?"Add extra instructions to your prompt":"Monthly Pro users only";
  }
  const status=$("obPromptTextStatus");
  if(status) status.textContent=monthly?"Add extra instructions without uploading an image":"🔒 Monthly Pro users only";
  if(!monthly){
    if(extraPromptWrap){extraPromptWrap.dataset.open="false";extraPromptWrap.classList.add("hidden");}
    if(extraPrompt)extraPrompt.value="";
    if(extraPromptCount)extraPromptCount.textContent="0 characters";
  }
};
window.obitrendUpdateAddTextProLock=updateAddTextProLock;
const updateExtraPromptUI=()=>{const count=(extraPrompt?.value||"").length;if(extraPromptCount)extraPromptCount.textContent=`${count} character${count===1?"":"s"}`;if(extraPromptWrap)extraPromptWrap.classList.toggle("hidden",!extraPromptWrap.dataset.open);if(addTextButton){const open=extraPromptWrap?.dataset.open==="true";addTextButton.setAttribute("aria-expanded",String(open));addTextButton.innerHTML=open?"<span>−</span> Hide Extra Text":"<span>＋</span> Add Text to Prompt";}if(extraPrompt?.value?.trim()){const status=$("obPromptTextStatus");if(status)status.textContent="Extra instructions will be combined automatically when you generate.";}}
addTextButton?.addEventListener("click",()=>{if(!isMonthlyProUser()){toast("🔒 Add Text to Prompt is available only to Monthly Pro users.");openPage("credits");return;}if(!extraPromptWrap)return;const open=extraPromptWrap.dataset.open==="true";extraPromptWrap.dataset.open=open?"false":"true";extraPromptWrap.classList.toggle("hidden",open);updateExtraPromptUI();if(!open)extraPrompt?.focus();});
extraPrompt?.addEventListener("input",updateExtraPromptUI);
clearExtraPrompt?.addEventListener("click",()=>{if(extraPrompt)extraPrompt.value="";updateExtraPromptUI();});
updateExtraPromptUI();updateAddTextProLock();
qsa("[data-ob-upload]").forEach(b=>b.addEventListener("click",()=>input.click()));qsa("[data-ob-generate]").forEach(b=>b.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();handleCreative();}));qsa("#generateCreativeBtn").forEach(button=>{button.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();handleUnifiedPrompt();});button.addEventListener("touchend",e=>{e.preventDefault();e.stopPropagation();if(!button.disabled)handleUnifiedPrompt();},{passive:false});});$("obProfileButton")?.addEventListener("click",()=>openPage("account"));$("obMenuButton")?.addEventListener("click",openSidebar);$("obSideClose")?.addEventListener("click",closeSidebar);renderRecentCreations();}


$("signInTab")?.addEventListener("click",()=>setAuthMode("signin"));$("signUpTab")?.addEventListener("click",()=>setAuthMode("signup"));$("signInBtn")?.addEventListener("click",e=>{e.preventDefault();authAction("signin")});$("signUpBtn")?.addEventListener("click",e=>{e.preventDefault();authAction("signup")});$("forgotBtn")?.addEventListener("click",resetPassword);$("authForm")?.addEventListener("submit",e=>{e.preventDefault();authAction(authMode)});$("toggleAuthPassword")?.addEventListener("click",()=>{const p=$("authPassword");const b=$("toggleAuthPassword");if(p){const show=p.type==="password";p.type=show?"text":"password";b?.setAttribute("aria-pressed",String(show));if(b)b.textContent=show?"Hide":"Show";}});$("authGoogleBtn")?.addEventListener("click",async()=>{try{const result=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+window.location.pathname}});if(result.error)throw result.error;}catch(error){setAuthStatus(safeMessage(error),"error")}});$("authAppleBtn")?.addEventListener("click",async()=>{try{const result=await supabase.auth.signInWithOAuth({provider:"apple",options:{redirectTo:window.location.origin+window.location.pathname}});if(result.error)throw result.error;}catch(error){setAuthStatus(safeMessage(error),"error")}});
function openVideoStudio(){if(typeof window.obitrendOpenVideoStudio==="function"){window.obitrendOpenVideoStudio();return;}const launcher=$("obitrendVideoLauncher");if(launcher){launcher.click();return;}let attempts=0;const timer=setInterval(()=>{if(typeof window.obitrendOpenVideoStudio==="function"){clearInterval(timer);window.obitrendOpenVideoStudio();return;}const ready=$("obitrendVideoLauncher");if(ready){clearInterval(timer);ready.click();return;}if(++attempts>=120){clearInterval(timer);toast("Video studio is still loading. Try again in a moment.");}},150);}qsa(".nav-item").forEach(button=>button.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();const page=button.dataset.page,tool=button.dataset.dashboardTool;if(page==="video"){closeSidebar();openVideoStudio();return;}openPage(page);if(tool==="models"||tool==="backgrounds"||tool==="colors"){if(account?.pro?.active){const toolName=tool==="models"?"model":tool==="backgrounds"?"background":"clothing";window.obitrendOpenCreationTool?.(toolName);}return;}if(tool==="templates"){toast("Choose a campaign prompt in Create Image to start from a template.");return;}if(tool==="support"){toast("Help & Support: open Settings for account and app assistance.");return;}}));qsa("[data-page-jump]").forEach(button=>button.addEventListener("click",()=>openPage(button.dataset.pageJump)));qsa("[data-coming-soon]").forEach(button=>button.addEventListener("click",()=>toast(`${button.dataset.comingSoon} is the next build section.`)));const openVideoStudioBtn=$("openVideoStudioBtn");openVideoStudioBtn?.addEventListener("click",openVideoStudio);
$("resetPasswordBtn")?.addEventListener("click",finishPasswordReset);$("menuBtn")?.addEventListener("click",openSidebar);$("overlay")?.addEventListener("click",closeSidebar);$("profileBtn")?.addEventListener("click",()=>openPage("account"));$("signOutBtn")?.addEventListener("click",async()=>{try{const result=await supabase.auth.signOut();if(result.error)throw result.error;}catch(error){toast(safeMessage(error));return;}session=null;account=null;setAuthStatus("Signed out.","success");showAuth();});
supabase.auth.onAuthStateChange((event,nextSession)=>{if(event==="PASSWORD_RECOVERY"){session=nextSession||session;showAuth();$("resetPasswordPanel")?.classList.remove("hidden");$("forgotBtn")?.classList.add("hidden");$("signInBtn")?.classList.add("hidden");$("signUpBtn")?.classList.add("hidden");setAuthStatus("Enter your new password.","success");return;}if(nextSession){session=nextSession;showDashboard();loadAccount().then(verifyReturnedPayment);return;}if(event==="SIGNED_OUT"){session=null;account=null;showAuth();}});

/* Reference dashboard interactions: tabs, video settings, and video handoff. */
function setupReferenceAuth(){
  const form=$("dashboardAuthForm"),email=$("dashboardAuthEmail"),password=$("dashboardAuthPassword");
  const status=$("dashboardAuthStatus"),signIn=$("dashboardSignInBtn"),signUp=$("dashboardSignUpBtn");
  const setStatus=(message,type="")=>{if(status){status.textContent=message;status.style.color=type==="error"?"#ff7777":"#6ef29f";}};
  const run=async(kind)=>{
    const e=email?.value.trim().toLowerCase()||"",p=password?.value||"";
    if(!e||!e.includes("@"))return setStatus("Enter a valid email address.","error");
    if(p.length<6)return setStatus("Password must be at least 6 characters.","error");
    if(signIn)signIn.disabled=true;if(signUp)signUp.disabled=true;
    setStatus(kind==="signin"?"Signing in…":"Creating your account…");
    try{
      const result=kind==="signin"
        ?await supabase.auth.signInWithPassword({email:e,password:p})
        :await supabase.auth.signUp({email:e,password:p});
      if(result.error)throw result.error;
      if(kind==="signup"&&!result.data.session){
        setStatus("Account created. Check your email if confirmation is required.");
        return;
      }
      await loadSession();
    }catch(error){console.error(error);setStatus(safeMessage(error),"error");}
    finally{if(signIn)signIn.disabled=false;if(signUp)signUp.disabled=false;}
  };
  form?.addEventListener("submit",e=>{e.preventDefault();run("signin");});
  signUp?.addEventListener("click",()=>run("signup"));
  $("dashboardForgotBtn")?.addEventListener("click",async()=>{
    const e=email?.value.trim().toLowerCase()||"";
    if(!e||!e.includes("@"))return setStatus("Enter your email first.","error");
    try{
      const result=await supabase.auth.resetPasswordForEmail(e,{redirectTo:window.location.origin+window.location.pathname});
      if(result.error)throw result.error;
      setStatus("Password reset instructions sent to your email.");
    }catch(error){setStatus(safeMessage(error),"error");}
  });
  $("dashboardPasswordToggle")?.addEventListener("click",()=>{
    if(!password)return;
    password.type=password.type==="password"?"text":"password";
  });
  $("dashboardGoogleBtn")?.addEventListener("click",async()=>{
    try{const result=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:window.location.origin+window.location.pathname}});if(result.error)throw result.error;}
    catch(error){setStatus(safeMessage(error),"error");}
  });
  $("dashboardAppleBtn")?.addEventListener("click",async()=>{
    try{const result=await supabase.auth.signInWithOAuth({provider:"apple",options:{redirectTo:window.location.origin+window.location.pathname}});if(result.error)throw result.error;}
    catch(error){setStatus(safeMessage(error),"error");}
  });
}
function setupReferenceDashboard(){
  const imageTab=$("obImageTab"), videoTab=$("obVideoTab");
  const setMode=(mode)=>{
    const image=mode==="image";
    imageTab?.classList.toggle("active",image);
    videoTab?.classList.toggle("active",!image);
    imageTab?.setAttribute("aria-selected",String(image));
    videoTab?.setAttribute("aria-selected",String(!image));
  };
  qsa(".ob-icon-nav-item").forEach(item=>item.addEventListener("click",()=>{
    const page=item.dataset.page||"home";
    qsa(".ob-icon-nav-item").forEach(x=>x.classList.toggle("active",x===item));
    openPage(page);
  }));
  qsa(".nav-item[data-page]").forEach(item=>item.addEventListener("click",()=>{
    const page=item.dataset.page||"home";
    qsa(".nav-item[data-page]").forEach(x=>x.classList.toggle("active",x===item));
    qsa(".ob-icon-nav-item[data-page]").forEach(x=>x.classList.toggle("active",x.dataset.page===page));
    openPage(page);
  }));
  qsa(".ob-head-icon").forEach(button=>button.addEventListener("click",()=>{
    if(button.getAttribute("aria-label")==="Notifications") toast("No new notifications.");
    else toast("Search is ready.");
  }));
  imageTab?.addEventListener("click",()=>setMode("image"));
  videoTab?.addEventListener("click",()=>{setMode("video");openVideoStudio();});

  qsa("[data-style-preset]").forEach(card=>card.addEventListener("click",()=>{
    qsa("[data-style-preset]").forEach(x=>x.classList.remove("selected"));
    card.classList.add("selected");
    selectedStylePreset=card.dataset.stylePreset||"Realistic";
  }));

  qsa("[data-ratio]").forEach(button=>button.addEventListener("click",()=>{
    qsa("[data-ratio]").forEach(x=>x.classList.remove("selected"));
    button.classList.add("selected");
    selectedImageRatio=button.dataset.ratio||"5:4";
  }));

  qsa("[data-video-duration]").forEach(button=>button.addEventListener("click",()=>{
    qsa("[data-video-duration]").forEach(x=>x.classList.remove("selected"));
    button.classList.add("selected");
    button.dataset.videoDuration && (window.obitrendVideoDuration=Number(button.dataset.videoDuration));
  }));

  $("obCameraMovement")?.addEventListener("click",()=>{
    const button=$("obCameraMovement");
    const current=button.dataset.movement||"Static Shot";
    const next=current==="Static Shot"?"Slow Pan":"Static Shot";
    button.dataset.movement=next;
    button.innerHTML=`<span>▣</span> ${next} <b>⌄</b>`;
  });

  $("generateVideoDashboardBtn")?.addEventListener("click",openVideoStudio);}

function obSecurityKey(suffix){return "obitrend_security_"+String(session?.user?.id||"guest")+"_"+suffix;}
function obB64u(bytes){let s="";const a=new Uint8Array(bytes);for(const b of a)s+=String.fromCharCode(b);return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");}
function obB64uBytes(value){const s=String(value).replace(/-/g,"+").replace(/_/g,"/");const p=s+"=".repeat((4-s.length%4)%4);const b=atob(p);return Uint8Array.from(b,c=>c.charCodeAt(0));}
async function obHash(value){const data=new TextEncoder().encode(String(value));const digest=await crypto.subtle.digest("SHA-256",data);return obB64u(digest);}
function obSecurityStorage(){return{biometric:localStorage.getItem(obSecurityKey("biometric"))==="1",voice:localStorage.getItem(obSecurityKey("voice"))==="1"};}
function obShowSecurityOverlay(message="Unlock to continue."){const overlay=$("obSecurityLockOverlay");if(!overlay)return;const text=$("obSecurityLockMessage");if(text)text.textContent=message;overlay.classList.remove("hidden");}
function obHideSecurityOverlay(){const overlay=$("obSecurityLockOverlay");if(overlay)overlay.classList.add("hidden");}
function obSecurityStatus(message,type=""){const el=$("obSecurityLockStatus");if(el){el.textContent=message;el.className=`form-status ${type}`.trim();}}
function obGetSpeechRecognition(){return window.SpeechRecognition||window.webkitSpeechRecognition||null;}
async function setupBiometricSecurity(){if(!session?.user?.id)return obSecurityStatus("Please sign in first.","error");if(!window.PublicKeyCredential||!navigator.credentials)return obSecurityStatus("Biometric / Face Lock is not supported on this device or browser.","error");try{const button=$("setupBiometricLock");if(button)button.disabled=true;const credential=await navigator.credentials.create({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:"OBITREND"},user:{id:new TextEncoder().encode(session.user.id),name:session.user.email||session.user.id,displayName:"OBITREND User"},pubKeyCredParams:[{type:"public-key",alg:-7},{type:"public-key",alg:-257}],authenticatorSelection:{residentKey:"required",requireResidentKey:true,userVerification:"required"},timeout:60000,attestation:"none"}});if(!credential)throw new Error("Biometric setup was cancelled.");localStorage.setItem(obSecurityKey("biometric"),"1");localStorage.setItem(obSecurityKey("credential"),obB64u(credential.rawId));obSecurityStatus("Biometric / Face Lock enabled.","success");if(button)button.textContent="Enabled";}catch(error){console.error("OBITREND biometric setup:",error);obSecurityStatus(error?.name==="NotAllowedError"?"Biometric setup was cancelled.":"Unable to enable Biometric / Face Lock.","error");}finally{const button=$("setupBiometricLock");if(button)button.disabled=false;}}
async function unlockWithBiometric(){if(!session?.user?.id)return;try{obSecurityStatus("Waiting for device authentication…");const credentialId=localStorage.getItem(obSecurityKey("credential"));const publicKey={challenge:crypto.getRandomValues(new Uint8Array(32)),rpId:location.hostname,userVerification:"required",timeout:60000};if(credentialId)publicKey.allowCredentials=[{type:"public-key",id:obB64uBytes(credentialId)}];const credential=await navigator.credentials.get({publicKey});if(!credential)throw new Error("Authentication was cancelled.");obAppLocked=false;obHideSecurityOverlay();obSecurityStatus("");}catch(error){console.error("OBITREND biometric unlock:",error);obSecurityStatus(error?.name==="NotAllowedError"?"Biometric authentication was cancelled.":"Biometric authentication failed.","error");}}
function obListenForVoice(onResult,onError){const Speech=obGetSpeechRecognition();if(!Speech){onError(new Error("Voice Lock is not supported on this device or browser."));return null;}const recognition=new Speech();recognition.lang="en-NG";recognition.continuous=false;recognition.interimResults=false;recognition.maxAlternatives=1;recognition.onresult=e=>onResult(String(e.results?.[0]?.[0]?.transcript||"").trim());recognition.onerror=e=>onError(new Error(e.error||"Voice recognition failed."));try{recognition.start();}catch(error){onError(error);}return recognition;}
async function setupVoiceSecurity(){if(!session?.user?.id)return obSecurityStatus("Please sign in first.","error");if(!obGetSpeechRecognition())return obSecurityStatus("Voice Lock is not supported on this device or browser.","error");const modal=$("obVoiceSetupModal"),input=$("obVoicePhraseInput"),continueBtn=$("obVoiceSetupContinue"),cancelBtn=$("obVoiceSetupCancel"),modalStatus=$("obVoiceSetupStatus");if(!modal||!input||!continueBtn||!cancelBtn)return;modal.classList.remove("hidden");input.value="";input.focus();const close=()=>modal.classList.add("hidden");cancelBtn.onclick=close;continueBtn.onclick=()=>{const expectedPhrase=String(input.value||"").toLowerCase().replace(/\s+/g," ").trim();if(!expectedPhrase){if(modalStatus){modalStatus.textContent="Enter a private voice phrase.";modalStatus.className="form-status error";}return;}const button=$("setupVoiceLock");if(button)button.disabled=true;if(modalStatus){modalStatus.textContent="Listening… say the exact phrase now.";modalStatus.className="form-status";}obListenForVoice(async transcript=>{const spoken=String(transcript||"").toLowerCase().replace(/\s+/g," ").trim();if(spoken!==expectedPhrase){if(modalStatus){modalStatus.textContent="Voice phrase did not match. Try again.";modalStatus.className="form-status error";}if(button)button.disabled=false;return;}localStorage.setItem(obSecurityKey("voiceHash"),await obHash(expectedPhrase));localStorage.setItem(obSecurityKey("voice"),"1");close();obSecurityStatus("Voice Lock enabled.","success");if(button)button.textContent="Enabled";},error=>{if(modalStatus){modalStatus.textContent=error.message||"Unable to enable Voice Lock.";modalStatus.className="form-status error";}if(button)button.disabled=false;});};}
async function unlockWithVoice(){if(!session?.user?.id)return;const expected=localStorage.getItem(obSecurityKey("voiceHash"));if(!expected)return obSecurityStatus("Voice Lock is not configured.","error");obSecurityStatus("Listening… say your voice phrase.");obListenForVoice(async transcript=>{const actual=await obHash(transcript.toLowerCase().replace(/\\s+/g," ").trim());if(actual===expected){obAppLocked=false;obHideSecurityOverlay();obSecurityStatus("");}else obSecurityStatus("Voice phrase did not match.","error");},error=>obSecurityStatus(error.message||"Voice unlock failed.","error"));}
function initSecurityLocks(){if(!session?.user?.id)return;const setup=$("setupBiometricLock"),voice=$("setupVoiceLock"),unlockBio=$("unlockBiometricLock"),unlockVoice=$("unlockVoiceLock");setup?.addEventListener("click",setupBiometricSecurity);voice?.addEventListener("click",setupVoiceSecurity);unlockBio?.addEventListener("click",unlockWithBiometric);unlockVoice?.addEventListener("click",unlockWithVoice);const state=obSecurityStorage();if(setup&&state.biometric)setup.textContent="Enabled";if(voice&&state.voice)voice.textContent="Enabled";if(state.biometric||state.voice){if(unlockBio)unlockBio.style.display=state.biometric?"":"none";if(unlockVoice)unlockVoice.style.display=state.voice?"":"none";obShowSecurityOverlay("Use your enabled security lock to continue.");}}

function setupAccountSettings(){const emailInput=$("settingsEmail"),passwordInput=$("settingsPassword"),emailBtn=$("saveSettingsEmail"),passwordBtn=$("saveSettingsPassword"),status=$("settingsStatus");const setStatus=(message,type="")=>{if(status){status.textContent=message;status.className=`form-status ${type}`.trim();}};emailBtn?.addEventListener("click",async()=>{if(!session)return setStatus("Please sign in first.","error");const email=String(emailInput?.value||"").trim().toLowerCase();if(!email||!email.includes("@"))return setStatus("Enter a valid email address.","error");emailBtn.disabled=true;try{const result=await supabase.auth.updateUser({email});if(result.error)throw result.error;setStatus("Email change request sent. Check the new email address to confirm the change.","success");}catch(error){setStatus(safeMessage(error),"error");}finally{emailBtn.disabled=false;}});passwordBtn?.addEventListener("click",async()=>{if(!session)return setStatus("Please sign in first.","error");const password=String(passwordInput?.value||"");if(password.length<6)return setStatus("Password must be at least 6 characters.","error");passwordBtn.disabled=true;try{const result=await supabase.auth.updateUser({password});if(result.error)throw result.error;if(passwordInput)passwordInput.value="";setStatus("Password changed successfully.","success");}catch(error){setStatus(safeMessage(error),"error");}finally{passwordBtn.disabled=false;}});$("obProfileButton")?.addEventListener("dblclick",()=>openPage("settings"));$("openSettingsBtn")?.addEventListener("click",()=>openPage("settings"));} setupAccountSettings();initSecurityLocks();setupCreative();
setupCreativeResultActions();setupImageCamera();setupGalleryImagePreview();setupLibraryGallery();setupReferenceAuth();setupReferenceDashboard();setupCreditOverlay();setupColorPromptEngine();
setupNotifications();
setupObAppLock();loadSession();
async function startProPayment(plan){
  if(!session?.access_token)return toast("Please sign in before purchasing Pro.");
  const button=document.querySelector('.pay-pro-btn[data-plan="'+plan+'"]');
  if(button){button.disabled=true;button.dataset.originalText=button.textContent;button.textContent="Connecting to Paystack…";}
  try{
    const email=String(session.user?.email||account?.user?.email||"").trim().toLowerCase();
    const response=await fetch("/api/paystack",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json",Authorization:`Bearer ${session.access_token}`},body:JSON.stringify({product:"OBITREND_PRO",plan,email})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data?.authorization_url)throw new Error(messageText(data?.error)||"Unable to start payment.");
    if(data?.reference){try{localStorage.setItem("obitrend_pending_payment_reference",String(data.reference));}catch{}}
    if(data?.handoff){try{localStorage.setItem("obitrend_payment_handoff",String(data.handoff));}catch{}}
    window.location.href=data.authorization_url;
  }catch(error){console.error("OBITREND payment error:",error);toast(safeMessage(error));if(button){button.disabled=false;button.textContent=button.dataset.originalText||"Continue to payment →";}}
}
async function verifyReturnedPayment(){
  const params=new URLSearchParams(window.location.search);
  const reference=params.get("reference")||params.get("trxref")||params.get("trx_ref");
  if(!reference||!session?.access_token)return;
  try{
    toast("Verifying your Paystack payment…");
    const response=await fetch("/api/paystack?reference="+encodeURIComponent(reference),{headers:{Accept:"application/json",Authorization:`Bearer ${session.access_token}`},cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok||!data?.ok)throw new Error(messageText(data?.error)||"Payment verification failed.");
    await loadAccount();
    toast(data?.duplicate?"Payment already applied.":"Payment confirmed. Your Pro credits are now available.");
    window.history.replaceState({},document.title,window.location.pathname);
    openPage("credits");
  }catch(error){console.error("OBITREND payment verification error:",error);toast(safeMessage(error));}
}
qsa(".pay-pro-btn").forEach(b=>b.addEventListener("click",()=>startProPayment(b.dataset.plan)));

qsa(".bottom-nav-item").forEach(button=>button.addEventListener("click",()=>{openPage(button.dataset.page);qsa(".bottom-nav-item").forEach(el=>el.classList.toggle("active",el===button));}));
