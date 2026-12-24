# Phone chat + approval part (tayyar, build mein lagana baqi)

Dell halka mode nahi hai. Sirf phone part hai.

## Verify (ho gaya)
- `Phone.cs` mein teeno anchors ek ek dafa mile: `case "note"`,
  `snap.Lead, snap.Why`, `TimeSpan.FromMinutes(1)`.
- `Kernel.Assistant` mojood hai, `Assistant.Ask(text, via, speak)` aur
  `Assistant.Decide(id, yes)` mojood hain.
- `Guardian.Pending()` pending approvals deta hai, har approval ka Id,
  Summary aur Expires hai. Decide sirf Origin.Owner se hota hai, phone
  paired owner hai, is liye approval phone se jaiz hai aur exact action
  se bandhi rehti hai.

## Patch (Phone.cs, build script se lagega)
1. `Take()` mein naye kinds:
   - `chat`: text (300 hadd barha kar 2000) seedha
     `k.Assistant.Ask(text, "phone", speak: false)` ko, jawab
     `phone_chat` table mein save (id, at, who, text), taake snapshot
     mein phone ko wapas jaye. Ek hi dost, ek hi guftagu, turns table
     mein via=phone likha jayega.
   - `approve` / `decline`: approval id ke saath
     `k.Assistant.Decide(id, yes)`, natija chat mein save.
   - `stop`: `k.Assistant.Interrupt()`.
2. Snapshot mein shamil: aakhri 30 chat messages aur pending approvals
   (id, summary, expires). Encrypted box waisa hi, server kuch nahi
   parh sakta.
3. Sync har 1 minute se kam karke 10 second, taake chat fori lage.
   Sirf tab jab phone paired ho.
4. Version 0.9.0, installer naam usi hisaab se.

## Phone web app (cloud/app, alag deploy)
- Chat wala hissa: messages list, likhne ki jagah, bhejna.
- Approval card: asal action summary ke saath Approve / Reject button.
- Stop button.
- Ye hissa installer mein nahi aata; user ke cloud node par alag se
  deploy hoga. PC wala hissa pehle, phir ye.

## Test
- Phone se "Chrome kholo" bhejo, jawab chat mein aaye.
- Koi approval wala kaam phone se mango, card phone par aaye,
  Approve dabane par wohi exact kaam ho, Reject par na ho.
- Stop dabane par kaam rukay.
- Asal saboot user ke Windows PC aur phone par hoga.
