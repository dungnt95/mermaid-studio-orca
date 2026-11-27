export const SAMPLE_CHAIN = `flowchart LR
    A([Start]) --> B[Process Step]
    B --> C{Decision?}
    C -->|Yes| D((Done))
`

export const SAMPLE_CHAIN_FRONTMATTER = `---
config:
  layout: studio-fixed
---
flowchart LR
    A([Start]) --> B[Process Step]
    B --> C{Decision?}
    C -->|Yes| D((Done))
`

export const SAMPLE_SUBGRAPH_LABELS = `flowchart TB
    Client([Web Client]) -->|HTTPS request| GW[API Gateway]
    subgraph Core["Core Services"]
        direction LR
        GW -->|auth check| Auth[Auth Service]
        Auth -.->|token ok| Orders[Order Engine]
        Orders -->|persist| DB[(Postgres)]
        subgraph Async["Async Workers"]
            Queue[[Job Queue]]
        end
        Orders ==>|enqueue| Queue
    end
    Queue -->|webhook| Client
`

export const SAMPLE_PARALLEL_AND_SELF_LOOP = `flowchart LR
    A[Gateway] -->|req| B[Worker]
    B -->|ack| A
    A -.->|retry| B
    B -->|heartbeat| B
    B -->|cleanup| B
`

export const SAMPLE_INCREMENTAL_NODE = `flowchart LR
    A[Input] --> B[Transform]
    B --> C[Validate]
    C --> D[New Sink]
`

export const SAMPLE_OST_RETENTION = `flowchart LR
    BO["<b>Outcome kinh doanh</b><br/>Retention<br/><i>Đề xuất: hiểu là thẻ còn được dùng,<br/>chưa được business xác nhận</i>"]:::biz
    PO["<b>Product outcome đề xuất</b><br/>Tỷ lệ thẻ có giao dịch<br/>trong 3 tháng<br/><i>Hiện tại: 48%</i>"]:::chosen
    PO5["<b>Product outcome con</b><br/>Tỷ lệ thẻ được gắn vào chi tiêu lặp lại:<br/>hoá đơn, nạp tiền, lưu thẻ ở Grab, Shopee"]:::prod
    BO --> PO
    PO --> PO5

    O1a["<b>O1a.</b> Tôi chưa dùng được thẻ:<br/>chưa nhận thẻ, chưa biết kích hoạt, cài PIN<br/><i>Giả định; một phần của 10.088 thẻ chưa kích hoạt</i>"]:::assume
    O1b["<b>O1b.</b> Tôi có thẻ rồi nhưng<br/>chưa có lý do để dùng lần đầu<br/><i>10.088 thẻ chưa kích hoạt; 52% không giao dịch 3 tháng</i>"]:::strong
    O1c["<b>O1c.</b> Tôi đã lỡ mở thẻ,<br/>ít nhất không muốn bị thiệt về phí<br/><i>Giả định; đúng với cả thẻ tự mở lẫn được yêu cầu mở</i>"]:::assume
    O2["<b>O2.</b> Tôi không thấy thẻ này<br/>mang lại gì cho mình<br/><i>71% chủ thẻ Cash Back chưa từng được hoàn;<br/>cần tính lại trên thẻ có chi tiêu</i>"]:::strong
    O3["<b>O3.</b> Kỳ này tôi không đủ tiền<br/>trả hết dư nợ<br/><i>17% có dấu hiệu đáo hạn, 4,5% bấm Trả góp;<br/>đáo hạn có thể là chủ động rút tiền</i>"]:::weak
    O4["<b>O4.</b> Tôi không chắc kỳ này phải trả<br/>bao nhiêu và hạn khi nào<br/><i>Chỉ thấy tần suất, chưa thấy nỗi đau</i>"]:::weak

    PO --> O1a
    PO --> O1b
    PO --> O1c
    PO --> O2
    PO --> O3
    PO --> O4

    O5a["<b>O5a.</b> Tôi không muốn phải nhớ<br/>trả hoá đơn mỗi tháng<br/><i>Giả định</i>"]:::assume
    O5b["<b>O5b.</b> Đằng nào cũng trả hoá đơn,<br/>trả bằng thẻ để được hoàn hoặc bù phí<br/><i>Giả định; 1.017 khách đã trả điện nước bằng thẻ</i>"]:::assume
    O5c["<b>O5c.</b> Tôi không biết thẻ này lưu được<br/>vào Grab, Shopee, ứng dụng hằng ngày<br/><i>Giả định; gọi xe và Shopee có tần suất giao dịch cao</i>"]:::assume
    PO5 --> O5a
    PO5 --> O5b
    PO5 --> O5c

    S1a1["Checklist bắt đầu: kích hoạt, PIN, giao dịch đầu"]:::sol
    S1a2["Ưu tiên hiển thị thẻ chưa kích hoạt"]:::sol
    O1a --> S1a1
    O1a --> S1a2

    S1b1["Ưu đãi giao dịch đầu tại merchant quen"]:::sol
    S1b2["Apple/Google Pay"]:::sol
    S1b3["Ưu tiên hiển thị thẻ ngủ"]:::sol
    O1b --> S1b1
    O1b --> S1b2
    O1b --> S1b3

    S1c1["Thông điệp chuyển chi tiêu sẵn có<br/>sang thẻ để bù phí thường niên<br/><i>Cần xác minh biểu phí trước</i>"]:::sol
    S1c2["Báo rõ ngày thu phí, số tiền,<br/>cách để phí không thành nợ quá hạn"]:::sol
    O1c --> S1c1
    O1c --> S1c2

    S21["Hoàn tiền: tiến độ trong kỳ, số đã nhận"]:::sol
    S22["Điều kiện miễn, bù phí thường niên"]:::sol
    S23["Ưu đãi Visa, Mastercard, merchant"]:::sol
    S24["Tích điểm<br/><i>Chưa biết có chương trình không</i>"]:::sol
    S25["Ưu đãi tập đoàn<br/><i>Chỉ có giá trị nếu đúng nhóm chi tiêu</i>"]:::sol
    O2 --> S21
    O2 --> S22
    O2 --> S23
    O2 --> S24
    O2 --> S25

    S31["Trả góp theo ngữ cảnh<br/><i>Cần quản trị rủi ro đồng ý</i>"]:::sol
    O3 --> S31

    S41["Trạng thái kỳ: số phải trả, hạn thanh toán"]:::sol
    S42["Nhắc hạn trước 3 đến 5 ngày"]:::sol
    O4 --> S41
    O4 --> S42

    S51["Thanh toán tự động bằng thẻ"]:::sol
    S52["Billing, Topup"]:::sol
    S53["Hướng dẫn lưu thẻ vào<br/>ứng dụng gọi xe, mua sắm"]:::sol
    O5a --> S51
    O5b --> S52
    O5b --> S51
    O5c --> S53

    TS["<b>Chuẩn tối thiểu</b><br/>Phải có, không kỳ vọng kéo retention"]:::table
    S61["Quản lý hạn mức"]:::sol
    S62["Bảo mật thẻ: khoá, PIN, bật tắt online"]:::sol
    S63["Thông tin thẻ"]:::sol
    TS --> S61
    TS --> S62
    TS --> S63

    NO["<b>Chưa có opportunity đứng sau</b>"]:::orphan
    S71["Tóm tắt chi tiêu theo merchant"]:::sol
    NO --> S71

    classDef biz fill:#cfe8ff,stroke:#2b6cb0,color:#102a43
    classDef chosen fill:#bee3f8,stroke:#2b6cb0,stroke-width:3px,color:#102a43
    classDef prod fill:#e2e8f0,stroke:#2b6cb0,color:#1a202c
    classDef strong fill:#c6f6d5,stroke:#2f855a,color:#1c4532
    classDef weak fill:#fefcbf,stroke:#b7791f,color:#5f370e
    classDef assume fill:#fed7d7,stroke:#c53030,color:#63171b
    classDef sol fill:#f7fafc,stroke:#718096,color:#1a202c
    classDef table fill:#e2e8f0,stroke:#4a5568,color:#1a202c
    classDef orphan fill:#ffffff,stroke:#c53030,stroke-dasharray:5 5,color:#63171b
`
