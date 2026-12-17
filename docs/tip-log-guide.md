# Tip log guide

Nail techs log their cash and card tips every day, by text or on a personal page. The office sees every day and the totals for the tax return.

1. [For staff](#for-staff)
2. [For techs, one page in Vietnamese, ready to send](#cho-thợ-nail-sổ-tip-trong-một-trang)

How it works inside: [system-architecture.md](system-architecture.md#tip-log).

---

## For staff

Button names are in English here; the Vietnamese screen has them in the same places.

### Once, by an administrator

**Settings → Organization → Tip number.** Enter the number that techs text their tips to. It must be a separate number, not the office number: when a tech replies STOP, the whole number is blocked for that phone. Until it is entered, nothing can be texted and "Print QR" is hidden. The personal link works without it.

### Get a tech started

**Way 1: the tech does it.** Open **Tip Log → Print QR**, print the sheet for the salon or send the file by Zalo. The tech scans it and sends the text `TIP`. Their phone has to belong to exactly one client.

If it does not, the tech is asked to contact the office, and administrators and managers see the request at the top of **Tip Log** ("… texted TIP and needs your help"). Open the right client and set up the tip log there. Only administrators see the full phone number and can add a client that is missing. A text to the tip number never creates a client.

**Way 2: you do it.** Open the client → **Tips** tab → check phone, time zone (where the tech works) and salon → **Set up and send invitation**. The text names your office, has the personal link, and asks the tech to reply YES to reminders.

- A client named "New Caller" (made by Ella after a call or text from an unknown number to the office number) needs the real name first.
- The same link can be texted once in 24 hours, and one phone gets at most 2 invitations in 24 hours. After that use **Copy link**.
- Reminders start only after the tech agrees: with a text `TIP`, YES or START, by logging tips by text, or with the button "Yes, send me reminder texts" on the page. Logging tips on the page alone is not an agreement.

### Every week: the Tip Log list

| Column                | Meaning                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| Status                | See below                                                                                                    |
| Last day logged       | The latest day with tips or a day off                                                                        |
| Last 14 days          | Days logged out of days expected, up to yesterday. Below it, how many texts Ella did not understand          |
| Missing this month    | Days without an entry, up to yesterday                                                                       |
| This month, This year | Cash and card together                                                                                       |
| Opened to share       | Last month whose report the tech opened to share with the salon, and how many finished months are still open |

| Status        | What to do                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| Invited       | Has not agreed and has not logged anything. Call, or send the invitation again                       |
| Active        | Nothing                                                                                              |
| Quiet 7+ days | Nothing logged for a week. Call: reminders now come only once a week, and end after about a month    |
| Stopped texts | Replied STOP. Only the tech can undo it, with a text `START` to the tip number. The page still works |
| Paused        | Your office paused the texts. The tech can still log tips                                            |

The box **Last 14 days** above the list adds up everybody who has started: the share of days logged, and the share of texts understood the first time. Days count from the day the tech agreed or first logged; a day off counts as logged. ("Missing this month" counts from the day you set up the tip log.)

- If few days are logged, call the techs who are quiet.
- If many texts are unclear, show those techs how to write them: two numbers, cash then card, `45 30`.
- When two techs share a phone and Ella cannot tell who wrote a text, it counts for both.

### The Tips tab of a client

- **Correct a day:** choose the day, change it, write the reason (required). The tech sees the new amounts and the note, not the reason. Every change stays in **Changes in this month**.
- **Several salons:** add them under **Salons**. Texts then ask which salon the tips are from. Mark a salon as left instead of renaming it.
- **New phone:** change it in **Settings** of the tip log. The old link stops working and the tech has to agree again, so send the new link. Changing the phone on the client record alone does not move the tip log; the tab shows a notice with a button for it.
- **Lost phone, or a link sent to the wrong person:** **Replace link**. The old one stops working at once. The new link goes to the phone in the tip log, so send it only when the tech has that number again; for another number, change the phone instead.
- **Close a year** when its tax return is done. Nobody can change it after that. Only administrators and managers can reopen it.
- Days of this year and last year can be changed; older years can only be read.

### Texts the tech gets

- One reminder an evening at the chosen time, only if today is not logged. Times after 8:45 PM are sent at 8:45 PM; nothing goes out from 9 PM on.
- After 3 evenings without an answer: one text each Sunday. After 4 of those: none, until the tech logs a day, sends a text Ella understands, or switches reminders off and on. Daily reminders also start again when you save the settings of the tip log, replace the link, or pause and resume the texts.
- One text a month, between the 1st and the 3rd, with last month's total and the link to the report. Months without tips get none.
- Only the tech can turn reminders on or off. Turning them off also ends the monthly text.

### The report for the salon

The salon needs the tips to put them on the 1099. The tech opens the report on the page and sends it; **Ella never contacts the salon**. "Opened to share" means exactly that: nobody knows whether the salon received it, so ask when it matters.

- When a day changes afterwards, the month has to be shared again and shows up as open.
- The report of a whole year exists once the year is over, and covers all its months.
- A report needs the name of the salon. The tech can enter a missing name; only your office can change one.
- You can download the same PDF in the Tips tab under **Reports for the salon**.

---

## Cho thợ nail: Sổ Tip trong một trang

> Văn phòng: điền số nhận tip và số văn phòng vào hai chỗ trong ngoặc vuông trước khi gửi.

**Mỗi tối, nhắn 2 số đến [số nhận tip]: tiền mặt trước, thẻ sau.**

| Muốn                                 | Nhắn          |
| ------------------------------------ | ------------- |
| Hôm nay tiền mặt $45, thẻ $30        | `45 30`       |
| Chỉ có tiền mặt                      | `45 0`        |
| Chỉ có thẻ                           | `0 30`        |
| Hôm nay nghỉ                         | `nghi`        |
| Ghi cho ngày khác, ví dụ 15 tháng 12 | `12/15 45 30` |
| Xem tổng tháng này và năm nay        | `tong`        |
| Sửa số đã ghi                        | `sua`         |
| Lấy link trang riêng                 | `link`        |
| Ngừng nhận tin nhắn                  | `STOP`        |
| Nhận tin lại                         | `START`       |

**Bắt đầu:** quét mã QR ở tiệm rồi gửi tin nhắn `TIP`, hoặc trả lời `YES` cho tin mời của văn phòng thuế.

**Cần nhớ**

- Chờ tin trả lời "Da ghi ..." rồi mới chắc là đã lưu. Nếu sổ hỏi lại, nhắn `1` hoặc `2` theo tin đó.
- Ngày đã có số mà nhắn thêm số mới, sổ sẽ hỏi: `1` là thay, `2` là cộng thêm.
- Nhắn trước 4 giờ sáng thì tính cho ngày hôm trước.
- Hai người dùng chung một điện thoại: nhắn tên trước, đúng như tên trong sổ, ví dụ `lan 45 30`. Với một số tên (như Minh, Mai, Thu) sổ có thể hỏi lại một câu rồi mới lưu.
- Chỉ ghi tiền khách tự nguyện cho thêm. Không ghi tiền công.

**Trang riêng của bạn** (mở bằng link trong tin nhắn, không cần mật khẩu)

- Xem từng ngày, ghi bù ngày quên, sửa số sai, xem tổng tháng và năm.
- Đổi giờ nhắc hoặc tắt tin nhắc ở mục **Cài đặt**. Tắt tin nhắc thì cũng không còn tin tổng kết mỗi tháng.
- Ai có link đều xem và sửa được sổ của bạn. Đừng gửi link cho người khác. Mất điện thoại thì báo văn phòng để đổi link.

**Mỗi tháng: gửi báo cáo cho tiệm.** Tiệm cần số này để ghi tip vào giấy 1099 của bạn.

1. Đầu tháng, mở link trong tin nhắn tổng kết.
2. Ở mục **Gửi báo cáo cho tiệm**, bấm **Xem báo cáo**, rồi **Chia sẻ PDF**.
3. Chọn tin nhắn, Zalo hoặc email, gửi cho chủ tiệm. Ella không tự gửi cho tiệm, nên hãy hỏi lại tiệm đã nhận chưa.
4. Nếu sau đó bạn sửa số của tháng đó, hãy gửi lại báo cáo mới.

**Bạn nhận bao nhiêu tin nhắn?** Nhiều nhất 1 tin nhắc mỗi ngày, chỉ khi hôm đó chưa ghi, và 1 tin tổng kết mỗi tháng. Nhà mạng có thể tính phí tin nhắn.

**Cần giúp?** Gọi văn phòng thuế: [số văn phòng].
