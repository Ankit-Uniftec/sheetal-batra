// ============================================================
// The explanation behind every dotted-underlined name on the CEO dashboard.
// Cards, headline figures, table columns and the small figures in a side panel
// look themselves up here by the name on screen (InfoContext in CeoUi.jsx), so
// one name is explained once and reads the same everywhere. A place that needs
// its own wording passes `info`.
//
// Each says what the number is, how it is worked out, and what is left out.
// ============================================================

const CARDS = {
  // Home
  "Today's Brief": "What needs your decision today: approvals first, then the largest rupee amounts.",
  "Value at Stake": "Money that needs watching. The rows overlap (a late order may also have a balance due), so they are not added up.",
  "Business Health": "Seven quick checks for the chosen period. Each is marked Healthy, Watch or Needs Attention against a fixed limit.",
  "Top Performers": "The leading sales channel, design, Sales Associate and more in the chosen period.",
  "Latest Orders": "The newest sales, whatever period is chosen.",
  "Best-Selling Designs": "Designs with the highest sales. In an order with several products, only the design's own share of the order value is counted.",
  "Top Sales Associates": "Store staff with the highest sales in the chosen period.",
  "Client Birthdays": "Clients whose birthday falls in the next 14 days, from the date of birth in their profile.",
  "Top Clients Gone Quiet": "Clients who bought before but have not ordered in the last 6 months, highest lifetime spend first.",
  // Sales
  "Sales Over Time": "Sales on each day, or each month for a long period. The dashed line is the comparison period, when one is chosen.",
  "Sales by Channel": "Net revenue from each place orders come from: stores, website, B2B, exhibitions and private orders.",
  "Share of Sales by Channel": "How the net revenue of the period is divided between the sales channels.",
  "Daily Sales Calendar, Last 6 Months": "One square for each day. The darker the square, the higher that day's sales.",
  "Sales by Order Value": "How many orders fall in each value range, and what they add up to.",
  "Largest Orders": "The orders with the highest value in the chosen period.",
  "Average Order Value Over Time": "Sales divided by the number of orders, for each day or month.",
  "Monthly Sales, Last 12 Months": "Net revenue for each of the last 12 calendar months. It does not follow the chosen period.",
  "Average Sales by Day of the Week": "What a typical Monday, Tuesday and so on brings in: total sales on that weekday divided by the number of those days.",
  // Cash
  "Cash Received by Payment Mode": "Payments received in the period, by how the client paid.",
  "Balance Due by Store": "What clients still owe, by the store that sold the order. All time, B2B left out.",
  "Balance Due by Sales Associate": "What clients still owe, by the person who sold the order. All time, B2B left out.",
  "Orders With a Balance Due": "Client orders that are not fully paid yet, after the filters on this page.",
  // Discounts, cancellations, revokes
  "Discount Rate by Sales Channel": "Discount given, as a share of the sales value before discount.",
  "Discount Given by Sales Associate": "The rupee discount on each person's orders. Cancelled orders are left out.",
  "Cancelled Orders Over Time": "Client and B2B orders cancelled, by the date they were cancelled. Revoked orders are shown separately.",
  "By Sales Channel": "Cancelled orders by the channel they were placed in. Click one to filter this page.",
  "By Cancellation Reason": "The reason chosen or typed when the order was cancelled.",
  "By Production Stage When Cancelled": "How far the furthest piece of the order had got. Orders stopped in production have already cost fabric and work.",
  "By Person Who Cancelled": "The login that cancelled the order. Older cancellations have no record of who did it.",
  "Cancelled Orders": "Every order cancelled in the chosen period.",
  "Revoked Orders Over Time": "Orders by the date they were revoked, whenever they were placed.",
  "Revoked Orders by Sales Channel": "Revoked orders by the channel they were placed in.",
  "Revoked Orders by Reason": "The reason given when the order was revoked.",
  "Revoked Orders by Production Stage": "How far the furthest piece of the order had got. Orders stopped in production have already cost fabric and work.",
  "Revoked Orders by Person Who Revoked": "The login that revoked the order. Older orders have no record of who did it.",
  "Revoked Orders": "Every order revoked in the chosen period.",
  "Revoked Orders by Store": "Client orders revoked in the chosen period, by the store that sold them. Stock and B2B orders are left out.",
  "Revoked Orders by Sales Associate": "Client orders revoked in the chosen period, by the person who sold them. Stock and B2B orders are left out.",
  // Stores & team
  "Sales Associates": "Everyone who sells in a store, including those with no sale in the period.",
  "Store Walk-Ins": "Visitors the team logged in the period, and how many of them bought.",
  "Walk-Ins by Source": "How visitors said they heard about the brand.",
  "Walk-In Conversion Rate by Sales Associate": "Of the visitors each person logged, the share who bought.",
  "Daily Sales by Store": "Sales on each day, split by store. B2B and website orders are left out.",
  "Cancellations and Returns by Sales Associate": "Orders of each person that did not end as a normal sale.",
  // Designs
  "Top Designs": "The designs with the highest sales. In an order with several products, only the design's own share of the order value is counted.",
  "Designs With Rising Sales": "Designs that sold more than in the comparison period, largest increase first.",
  "Designs With Falling Sales": "Designs that sold less than in the comparison period, largest drop first.",
  "Sales by Colour": "Sales of pieces in each colour, from the colour chosen on the order.",
  "Pieces Sold by Size": "How many pieces were ordered in each size.",
  "Lowest-Selling Designs": "Designs that did sell in the period, lowest sales first.",
  "Live Designs Not Sold in 3 Months": "Designs on sale that no one has ordered in the last 90 days.",
  "Alterations by Design": "Alteration requests for each design. Many for one design can point to a sizing problem.",
  // Clients
  "Clients by Order Frequency": "How many clients ordered once, 2 to 3 times, or 4 times or more.",
  "Sales by City": "Sales by the city an order went to. Orders collected at a store count under that store's city. B2B is left out.",
  "Lifetime Spend by Store": "Everything clients of each store have spent, all time. A client of two stores counts in both.",
  "All Clients": "Every client with an order, with what they have spent. B2B partners are left out.",
  // B2B and consignment
  "Sales by B2B Order Type": "Buyout is bought outright, consignment is held by the partner and paid for later, and a client order is made for a partner's client.",
  "Top Designs Ordered by Partners": "Designs with the highest value in B2B orders.",
  "Partners With the Highest Balance Due": "Order value minus payments received, on orders placed in the period.",
  "All Partners": "Every partner with an order in the period.",
  "Consignment Stock": "Pieces recorded as held by partners, all time.",
  "Consignment Orders, Last 12 Months": "Value of consignment orders placed each month. It does not follow the chosen period.",
  "Still to Collect by Age": "Consignment orders already sent but not fully paid, by days since the order was placed.",
  "Partners With the Most to Collect": "Consignment value not yet received from each partner.",
  "Top Designs on Consignment": "Designs with the highest value in consignment orders.",
  "Consignment by Partner": "Every partner with a consignment order in the period. The app does not record what a partner has sold, so that is not shown.",
  // Comms
  "Comms Orders by Engagement": "How Comms orders split across barter, gifting, sourcing and personal orders.",
  "Comms Orders, Last 12 Months": "Comms orders placed each month, split by engagement. Cancelled and rejected orders are left out.",
  "Top Designs Sent": "The designs sent out most through Comms, by pieces.",
  "Top Recipients": "The people and agencies who received the most Comms orders.",
  "Comms Orders by Occasion": "What the outfits were for, as typed on each order.",
  "Comms Orders by Agency": "The agency each order came through. Orders with no agency are left out.",
  "Comms Orders by Request Source": "Whether the request came through an agency or from the person directly.",
  "Sourcing Outfits Not Returned": "Sourcing outfits that went out and are not marked returned yet, the most overdue first. All time.",
  "Condition of Returned Outfits": "How sourcing outfits came back. All time.",
  "PR Results": "From the PR record of each approved barter, gifting and sourcing order. All time.",
  // Exhibitions
  "Waiting for Your Approval": "Exhibitions the team has proposed. They go live only after you approve them.",
  "All Exhibitions": "Every exhibition, with its orders and what remains after the partner's share.",
  // Targets
  "Target Coach": "What each person must sell per day, counting today, to reach this month's target.",
  "Sales Growth by Channel": "Each channel's sales against the comparison period.",
  // Production and vendors
  "Due Soon, Still Early": "Made-to-order orders due within 7 days that are still at Order Received or Cloth Issue.",
  "Open Client Orders by Production Stage": "Where each open client order stands. An order counts at the stage saved on the order.",
  "Open Client Orders by Delivery Date": "Open client orders grouped by how close, or how far past, the promised delivery date is.",
  "Orders Past Delivery Date": "Open client orders whose promised delivery date has passed.",
  "Vendor Scorecard": "How each outside vendor is doing, from the scans when pieces leave and come back.",
  // Accounts, stock
  "Order Lines": "One line for each product sold, with its GST, after the filters on this page.",
  "Stock by Location": "Ready pieces at each store, partner and warehouse, as counted in the Stock Room.",
  "Stock by Design": "Every design with its ready pieces.",
  "Stock at": "The designs with ready pieces at this location.",
};

const SALES = "Order value after discount. Exhibition orders count after the partner's share. Cancelled, revoked, returned and refunded orders, stock orders and alterations are left out.";
const FIGURES = {
  // Money
  "Sales": SALES, "Total Sales": "What clients were billed after discount in the chosen period, before exhibition partners take their share. Cancelled, revoked, returned and refunded orders, stock orders and alterations are left out.",
  "Net Revenue After Exhibition Share": "Total sales minus the share kept by exhibition partners.",
  "Net Revenue": "Sales minus the share kept by exhibition partners.",
  "Order Value": "The order's total after discount.", "Total Order Value": "The value after discount of all these orders added up.",
  "Average Order Value": "Sales divided by the number of orders.",
  "Number of Orders": "Sales orders placed in the chosen period. Cancelled and stock orders are left out.",
  "Orders": "How many orders this counts.", "Pieces": "How many garments this counts.", "Clients": "How many different clients, by phone number.",
  "Sales Today So Far": "Sales since midnight, compared with the same weekday last week.", "Sales Yesterday": "Sales placed yesterday.",
  "Cash Received": "Payments received in the period, at the time of order and later. It includes payments on older orders.",
  "Amount Received": "Payments recorded so far.", "Received": "Payments recorded so far.",
  "Balance Due": "Order value minus payments received.", "Balance Due from Clients": "What clients still owe on all orders, all time. B2B is left out.",
  "Balance Due from B2B Partners": "What partners still owe on orders placed in the chosen period.", "Balance Due from Partners": "What partners still owe on orders placed in the chosen period.",
  "Value of Open Orders": "Client orders placed but not delivered yet, all time.",
  "Share of Sales": "This row's part of all sales in the table.", "Share of Store Sales": "This store's part of all store sales in the period.", "Share of Pieces": "This row's part of all pieces in the table.", "Share of Discount": "This code's part of all discount given.",
  "Over 60 Days": "Balance due more than 60 days after the delivery date.", "Days Past Delivery": "Days since the promised delivery date.",
  "Amount": "The payment received.", "Payment Mode": "How the client paid.", "Payment Status": "Whether the order is paid, partly paid or unpaid.",
  "Gross Value": "Price before discount.", "Invoice Value": "Price after discount, with GST.", "GST": "GST included in the price.", "Total GST": "GST included in the price of these lines.",
  "Price": "The price in the catalogue.",
  // Discounts
  "Discount": "Rupees taken off the price.", "Discount Given": "Rupees taken off the price.", "Total Discount Given": "Rupees taken off the price on all orders in the period. Cancelled orders are left out.", "Total Discount": "Rupees taken off the price on these lines.",
  "Discount Rate": "Discount as a share of the price before discount.", "Sales After Discount": "What was left to pay after the discount.", "Sales on These Orders": "The value of the orders that used this code.",
  "Code": "The discount code used. Rows in grey are orders where the code itself was not saved.",
  // Lost orders
  "Cancelled Order Value": "Value of client and B2B orders cancelled in the period. Revoked orders are shown separately.",
  "Returned & Exchanged Order Value": "Value of orders placed in the period that were returned or exchanged. An order that was both counts once.",
  "Refunded Order Value": "Value of orders placed in the period that were refunded.",
  "Cancelled": "Orders placed in the period that were cancelled.", "Returned": "Orders placed in the period that were returned.", "Exchanged": "Orders placed in the period that were exchanged.", "Refunded": "Orders placed in the period that were refunded.",
  "Revoked": "Client orders revoked in the period, whenever they were placed.",
  "Revoked Order Value": "Value of client and B2B orders revoked in the period. Orders for our own stock are not sales, so they are counted separately.",
  "Revoked After Production Started": "Revoked orders where at least one piece had already moved past Order Received.",
  "Revoked Stock Orders": "Orders for our own stock that were revoked in the period.",
  "Average Days Before Revoking": "Days from placing the order to revoking it, on average.",
  "Days Before Revoking": "Days from placing the order to revoking it.",
  "Cancellation Date": "The day the order was cancelled.", "Cancelled On": "The day the order was cancelled.", "Cancelled By": "The login that cancelled it. Older orders have no record.", "Revoked On": "The day the order was revoked.", "Revoked By": "The login that revoked it. Older orders have no record.",
  "Reason": "The reason given by the team.",
  // Clients
  "Total Clients": "Every client with at least one order, all time, by phone number.", "Repeat Client Rate": "Clients with more than one order, as a share of all clients.",
  "New Clients": "Clients whose first ever order was in the chosen period.", "Returning Clients": "Clients who ordered in the period and had also ordered before.",
  "Lifetime Spend": "Everything the client has spent, all time.", "Last Order": "The date of the client's latest order.", "First Order": "The date of the client's first order.", "Bought From": "The stores and channels the client has ordered from.", "Days to Go": "Days until the birthday.", "Birthday": "From the date of birth in the client's profile.",
  "Repeat Clients": "Clients of this group with more than one order, all time.", "Age Group": "The client's age on the day of the order.", "Top Design": "The design this group buys most.", "Top Size": "The size this group buys most.", "Top Colour": "The colour this group buys most.",
  // Team and targets
  "Monthly Target": "The target set for this month. If none is set, the latest earlier target is carried forward.", "This Month's Target Achieved": "Sales this month as a share of the monthly target.", "Target Achieved": "Sales this month as a share of the monthly target.", "Monthly Target Achieved": "Sales this month as a share of the monthly target.",
  "Sales This Month": "Sales from the 1st of this month until now.", "Sales This Month So Far": "Sales from the 1st of this month until now, compared with the same days last month.", "Projected Sales This Month": "Where the month ends if every remaining day sells like the average day so far.",
  "Team Monthly Target Achieved": "Sales this month of everyone with a target, as a share of their targets added up.", "Team Sales Needed Per Day": "What the team must sell each day, counting today, to reach the targets added up.",
  "Average Per Day So Far": "Sales this month divided by the days gone by.", "Average Per Day": "Sales this month divided by the days gone by.", "Needed Per Day": "What is left of the target, divided by the days left counting today.",
  "This Period": "Sales in the chosen period.", "Previous Period": "Sales in the period it is compared with.", "Change": "The difference from the comparison period.", "Change %": "The difference from the comparison period, in percent.",
  "Visitors": "Store visitors logged by the team.", "Bought": "Visitors who placed an order.", "Conversion Rate": "Visitors who bought, as a share of all visitors.",
  // B2B, consignment
  "Total B2B Sales": "Value of B2B orders placed in the period. Cancelled and revoked orders are left out.", "Number of B2B Orders": "B2B orders placed in the period.", "New Partners": "Partners whose first ever order was in the period.",
  "Delivered": "Orders dispatched, delivered or completed.", "Pending": "Orders not yet dispatched. Rejected orders are left out.",
  "Consignment Order Value": "Value of consignment orders placed in the period.", "Pieces Sent": "Pieces on consignment orders that have been dispatched.", "Still to Collect": "Consignment order value minus payments received. Returned pieces are shown separately and are not taken off here.", "Pieces Returned by Partners": "Pieces a merchandiser recorded as returned after dispatch.",
  "Pieces Still With Partners": "Pieces sent minus pieces sold and returned.", "Sell-Through Rate": "Pieces sold as a share of pieces sent.",
  // Comms
  "Comms Orders": "Barter, gifting, sourcing and personal orders placed in the period. Cancelled and rejected ones are left out. They are never part of any sales figure.",
  "Notional Value": "What the outfits would sell for at full price, with extras. Most Comms orders bring in no money, so this is the value given out or lent.",
  "Outfits Out on Sourcing": "Sourcing orders that went out and are not marked returned yet. All time.", "PR Captured": "Approved barter, gifting and sourcing orders that have a PR record filled in. All time.",
  "Engagement": "The type of Comms order: barter, gifting, sourcing or a personal order.", "Occasion": "What the outfit was for.", "Return Date": "The day the outfit was due back.", "Recipient": "Who received the outfit.",
  // Exhibitions
  "Waiting for Approval": "Exhibitions the team has proposed that you have not approved or rejected yet.", "Total Exhibition Sales": "Sales at all exhibitions, before the partner's share.", "Net Revenue After Partner Share": "Exhibition sales minus the partner's share.", "Exhibitions With Sales": "Exhibitions with at least one order.",
  // Production
  "Open Client Orders": "Client orders not yet delivered. Stock orders are left out.", "Orders Past Delivery Date": "Open client orders whose promised date has passed.", "On-Time Delivery Rate": "Of the orders delivered in the period, the share delivered by the promised date.", "QC Failure Rate": "Quality checks that failed, as a share of all checks in the period.",
  "Production Stage": "The latest stage scanned for the order.", "Promised Date": "The delivery date given to the client.", "Delivery Date": "The delivery date given to the client.", "Days Late": "Days since the promised delivery date.", "Average Days Here": "How long, on average, these orders have been at this stage.", "Status": "Where the order stands now.", "Order Status": "Where the order stands now.",
  // Vendors
  "Pieces Out With Vendors": "Pieces scanned out to a vendor and not scanned back in.", "Pieces Past Return Date": "Pieces still with a vendor after the date they agreed to return them.", "Pieces Returned": "Pieces scanned back in from a vendor in the period.", "On-Time Return Rate": "Of the pieces returned in the period, the share that came back by the agreed date.",
  "Pieces Out": "Pieces scanned out and not back yet.", "Pieces Out Now": "Pieces scanned out and not back yet.", "Past Return Date": "Pieces still out after the agreed return date.", "Returned Late": "Pieces that came back after the agreed date.", "Average Days Out": "Days from leaving to coming back, on average.", "Average Days Late": "Days after the agreed date, on average, for pieces that came back late.", "Agreed Return": "The date the vendor agreed to return the piece.",
  "Result": "Whether the piece passed the quality check.", "Alterations": "Alteration requests for this design.",
  // Stock
  "Pieces in Stock": "Finished pieces ready to sell, as counted in the Stock Room.", "Ready Pieces": "Finished pieces ready to sell.", "One-Off Pieces": "Pieces made to a custom combination, counted separately from the standard sizes.", "Value at MRP": "Pieces multiplied by their MRP.", "Stock Value": "Ready pieces multiplied by their MRP.",
  "Designs Low on Stock": "Designs with 1 to 4 ready pieces left.", "Designs Out of Stock": "Designs that had ready pieces before and have none now.", "Consignment Pieces With Partners": "Pieces sent to partners on consignment and not yet recorded as sold or returned.",
  "Open Stock Orders": "Orders for our own stock that are not finished yet.", "In Production": "Stock orders that have started and are not finished.", "Overdue": "Not finished, and past the date they were due.", "Due in 7 Days": "Not finished, and due within the next 7 days.",
  "Quantity": "How many outfits the order is for.", "Stock For": "The store or partner the stock is meant for.", "Last Sold": "The last time anyone ordered this design.", "Added On": "The day the design was added to the catalogue.",
  // Panels
  "Lifetime Sales": "Sales of this design, all time.", "Pieces Sold": "Pieces ordered, all time.", "Value of This": "This design's own share of the order value.", "Pieces of This": "Pieces of this design in the order.",
  "Rows": "How many lines are in this list.", "Rows Found": "How many lines match your search.",
  "Sales, Last 6 Months": "Sales in each of the last 6 months.", "Top Designs Bought": "The designs this client has spent the most on.", "Top Designs Sold": "The designs this person has sold the most of.", "Pieces Bought by Age Group": "The age of the clients who bought this design.",
  "Average Sales": "Sales on that weekday divided by how many of those days there were.", "Days Counted": "How many of those weekdays are in the period.",
  // Who and what
  "Order": "The order number. Click the row to open the order.", "Order Number": "The number printed on the order.", "Order Date": "The day the order was placed.", "Placed": "How long ago the order was placed.", "Client": "The name on the order.", "Name": "The person's name.", "Phone Number": "The number saved with the client.",
  "Sales Associate": "The person who placed the order for the client.", "Role": "The person's job in the app.", "Partner": "The B2B partner. Branches with the same name also show their location.", "Vendor": "The outside vendor the pieces were sent to.", "Production Head": "Who runs production of this stock order.", "Visitor": "The name the visitor gave.",
  "Design": "The design's name in the catalogue.", "Designs": "The designs in the order.", "Size": "The size chosen on the order.", "Colour": "The colour chosen on the order.", "SKU": "The product code.",
  "Measure": "What is being measured.", "What": "What the money is about.", "Value": "The amount in rupees.", "Notes": "More about this row.", "Day": "The day the orders were placed.", "Month": "The month the orders were placed.", "Date": "The day it was recorded.", "Received On": "The day the payment was received.", "Type": "What kind of entry this row is.",
  "Change vs Previous": "The difference from the comparison period, in percent. Choose a comparison to see it.", "Source": "How the visitor heard about the brand.", "Order Type": "Buyout, consignment or client order.", "Cancellation Reason": "The reason chosen or typed when the order was cancelled.", "Production Stage When Cancelled": "How far the furthest piece had got.", "Person Who Cancelled": "The login that cancelled the order.",
  "Code Saved": "No means the order has a discount but the code itself was not saved.", "Exhibition": "An exhibition where orders were taken.", "Private": "Private orders, taken outside the stores.", "Location": "Where it is.", "Start Date": "The first day of the exhibition.",
  "Total": "Everything in this row added up.", "Bought Most By": "The group that bought the most of it.", "Made For": "Whom the piece was ordered for: Women, Men or Kids on the order form, and Boy or Girl for kids pieces.", "Women": "Pieces ordered for women.", "Men": "Pieces ordered for men.", "Boys": "Kids pieces ordered for a boy.", "Girls": "Kids pieces ordered for a girl.", "Kids, Not Recorded": "Kids pieces ordered before Boy or Girl was asked.", "Average Price per Piece": "Sales divided by the number of pieces, after discounts.", "Placed By": "Who entered the order.", "Pieces With It": "Pieces this age group bought in this design, colour or size.", "Share of Their Pieces": "Out of all the pieces this age group bought.", "Age": "Days since the order was placed.",
  "Agency": "The agency the request came through.", "Request Source": "Through an agency, or from the person directly.", "Condition": "How the outfit came back.", "Barter": "Outfits given in exchange for coverage.", "Gifting": "Outfits given as a gift.", "Sourcing": "Outfits lent for a shoot or event, to be returned.", "Personal order": "Orders placed through Comms for someone's own use.", "Not Recorded": "The order does not say.",
  "Due in the Next 7 Days": "Open client orders promised for the coming week.",
  // Headings inside a side panel
  "Top Designs": "The designs with the highest sales here, counting only the design's own share of each order.", "Top Sales Associates": "The people who sold the most of it.", "Sales Associates": "Who placed this client's orders.", "Sales by Age Group": "The age of the clients on the day they ordered, from the date of birth in their profile.",
  "Orders This Period": "Every order behind these figures, in the chosen period.", "Recent Orders": "The newest orders with this design, in the chosen period.", "All Orders": "Every order of this client, all time.", "Exhibition Orders": "Every order taken at this exhibition.", "Items Ordered": "The products in this order.", "Outfits": "The outfits in this order.",
  "Sizes": "How many pieces were ordered in each size.", "Colours": "How many pieces were ordered in each colour.", "Sizes Ordered": "The sizes this client has ordered.", "Colours Ordered": "The colours this client has ordered.", "Profile History": "Changes made to the client's profile, with who made them.",
  "Work Given": "How many pieces went to this vendor for each kind of work.", "Orders With Pieces Past Return Date": "Orders with a piece still at this vendor after the agreed date.",
  "Highlight": "What this row is about.", "Store": "The store that sold the order.", "Sales Channel": "Where the order was placed: a store, the website, B2B, an exhibition or privately.", "Sold By": "The person who placed the order for the client.", "City": "Where the order went. For store pickups, the store's city.",
};

/** The names as they can appear: "Cancelled Orders (12)", "Top 10 Designs", "Sales, This month", "Total Pieces". */
const forms = (label) => {
  const s = String(label || "").replace(/\s*\([\d,.]+[^)]*\)$/, "").replace(/^Top \d+ Designs$/, "Top Designs").replace(/^Stock at .*/, "Stock at")
    .replace(/^[\d,]+ Order Lines$/, "Order Lines").replace(/^[\d,]+ orders · .*/, "Orders With a Balance Due").trim();
  return [s, s.replace(/,.*$/, ""), s.replace(/^Total /, "")];
};
const lookIn = (dict, label) => { const k = forms(label).find((f) => dict[f]); return k ? dict[k] : undefined; };

/** Names that come from the data: age groups, stores and how late an order is. */
const PATTERNS = [
  [/^(Under \d+|\d+ to \d+|\d+ and Over)$/, "Clients of this age on the day of the order, from the date of birth in their profile."],
  [/^Value of /, "The share of the order value that belongs to this product alone."],
  [/ Store$/, "Orders sold by this store."],
  [/^Late by /, "Open client orders this far past the promised delivery date."],
];

/** The explanation for a name on screen. `kind` "card" looks in the card titles first. */
export const infoFor = (label, kind) => (typeof label !== "string" ? undefined
  : kind === "card" ? lookIn(CARDS, label) : lookIn(FIGURES, label) || PATTERNS.find(([test]) => test.test(forms(label)[2]))?.[1]);
