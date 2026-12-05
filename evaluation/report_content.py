pages = [[('title', 'Food Recall Watch: Optional User Evaluation'),
  ('sub', 'CSE 571 | User reviews and findings'),
  ('heading', 'Purpose and method'),
  ('body',
   'We wanted to see how Food Recall Watch could help three types of people: someone checking their '
   'groceries, someone working in public health, and someone with a visual design background. We focused on '
   'whether each person could find a place to start, understand the charts, and get the details they '
   'needed.'),
  ('body',
   'These are role-play reviews based on the current UI and project files. The people and their comments are '
   'made up for this exercise; they are not real study participants.'),
  ('body',
   'We used a task walkthrough. For each role, we chose a task and reviewed the steps needed to answer it. '
   'We looked at the buttons, labels, filters, charts, and help text along the way. We asked where someone '
   'might get stuck or read a result the wrong way. This let us review how the design supports a task, '
   'rather than only how the page looks.'),
  ('heading', 'Review setup and data collected'),
  ('body',
   'All three roles assume someone opening the dashboard for the first time on a computer. The general user '
   'wants to check food they bought and has little experience with dashboards. The public health worker '
   'wants to compare patterns. The designer looks at how the page is organized and how easy the controls are '
   'to understand.'),
  ('body',
   'We collected notes from the UI code and project files about the steps for each task, the help already '
   'available, and possible points of confusion. We used those notes to write the sample reviews below. We '
   'did not measure task times, record real user comments, or collect ratings.'),
  ('heading', 'Review 1: General user'),
  ('body',
   'Task: Look up a grocery product, check whether it was shipped to Ohio, read the recall details, and save '
   'the record. Start with "Checking my groceries," choose a state, and search for the product or brand.'),
  ('body',
   '"I mostly want to know if something in my fridge is on the list. The groceries button gives me a place '
   'to start without having to figure out the whole page. The search box is probably what I would use most. '
   'Having the product details and lot codes together is useful because the brand name alone might not tell '
   'me whether I have the same item."'),
  ('body',
   '"If my search comes back empty, I want to know why. Does that mean there is no recall, or did I leave a '
   'filter on? A short message telling me to check the dates and filters would help. I also expect a ZIP '
   'code search to show something close to my house, so the note explaining that it only picks my state '
   'needs to be easy to see."'),
  ('body',
   'Finding: The product search and details panel fit this task. Empty results need a clear explanation so '
   'someone does not mistake a filtered search for a full check of every record.')],
 [('title', 'Public health and visual design reviews'),
  ('heading', 'Review 2: Public health worker'),
  ('body',
   'Task: Compare Ohio with nearby states, look at monthly changes, and check causes within a food group. '
   'Then look at the ingredient network and explain what its connections mean.'),
  ('body',
   '"For my work, the monthly chart and cause heatmap are the parts I care about most. They give me a '
   'starting point for a closer look. If a month stands out, I want to narrow the dates and see the records '
   'behind that change. Keeping the charts connected saves me from setting up the same search in several '
   'places."'),
  ('body',
   '"I need to know what the numbers count before I compare them. One recall can cover several products, so '
   'switching between events and products changes the answer. The map also needs careful reading. A state '
   'with more recalls is not automatically a state where people are more likely to get sick. A nationwide '
   'recall can show up in many states at once."'),
  ('body',
   '"I like having the outbreak data nearby, but I need the dates to be obvious. If that data is older than '
   'the recall data, I could end up comparing different periods. I also would not assume an outbreak came '
   'from one of the recalls on the page. The dashboard says they are not linked."'),
  ('body',
   '"The dashed lines in the ingredient chart give me something to look into, but they do not prove that two '
   'firms share a supplier. I would want that explanation next to the chart. It is easy to read a line '
   'between two things as a confirmed connection."'),
  ('body',
   'Finding: The linked charts fit this kind of work. The main concern is making sure the dates, counting '
   'method, and limits of the data are clear before someone draws a conclusion.'),
  ('heading', 'Review 3: Visual designer'),
  ('body',
   'Task: Review the page order, chart choices, colors, labels, and clickable parts. Check whether the '
   'design makes sense for both a quick search and a longer look at the data.'),
  ('body',
   '"The headings help me understand the order of the page. Starting with nearby recalls makes sense, and '
   'the later sections give people room to look deeper. I also like keeping the full record in a side panel. '
   'Putting all those details on the main page would make it harder to scan."'),
  ('body',
   '"The chart choices make sense for the most part. The map shows where food went, the bars compare counts, '
   'and the heatmap shows causes across food groups. The stacked bars are useful for seeing the mix of '
   'recall classes. Comparing the middle sections is harder, though, because they start at different '
   'heights."'),
  ('body',
   '"I want it to be more obvious which parts I can click. A new user might see the charts as pictures and '
   'miss that selecting something changes the results. The sentence showing the current filters helps '
   'explain those changes. I would also check the page with a keyboard, on a smaller screen, and without '
   'relying on color before saying it works well for everyone."'),
  ('body',
   'Finding: The page has a sensible order. Clearer click cues and visible selections would help people use '
   'it. Keyboard access, contrast, and smaller screens still need testing.')],
 [('title', 'Analysis and main findings'),
  ('heading', 'How we reviewed the notes'),
  ('body',
   'We grouped the notes into four areas: getting started, reading the charts, keeping track of filters, and '
   'understanding what the data can show. We gave more weight to problems that could lead to a wrong answer. '
   'For example, mistaking an inferred link for a confirmed supplier connection matters more than taking an '
   'extra click to open a record.'),
  ('body',
   'The three roles have different needs. The general user wants a quick answer about one product. The '
   'public health worker needs to compare records and explain patterns. The designer focuses on whether the '
   'page makes those actions clear. Since all three reviews come from the same walkthrough, their agreement '
   'does not count as agreement among real participants.'),
  ('heading', 'Connections to the course'),
  ('body',
   'Designing around user tasks: Each chart should help answer a question. Search helps someone find a '
   'product. The map shows where recalled food was shipped. The monthly chart shows changes over time. The '
   'heatmap helps compare causes across food groups. These tasks explain why the dashboard uses several '
   'views.'),
  ('body',
   'Overview, filtering, and details on demand: The page starts with a broad view. A person can narrow it by '
   'state, date, or product, then open a record for details. This keeps the main page readable while still '
   'giving people access to lot codes, dates, and source links.'),
  ('body',
   'Linked views: Selecting something in one chart changes the other views. This helps people follow a '
   'question through the data without starting over. It also makes clear filter labels important. A lower '
   'count might mean the filters changed, not that there were fewer recalls over time.'),
  ('body',
   'Visual encoding: This means how charts use position, size, and color to show data. Bar lengths help '
   'compare counts. Color shades help show patterns on the map and heatmap. Labels still matter because '
   'people should not have to rely on color alone. Exact values help when two shades or bar sections are '
   'hard to compare.'),
  ('body',
   'Data limits: The display should make clear what the data does and does not tell us. State-level records '
   'do not identify a specific store. Product counts do not tell us the amount of food affected. Dashed '
   'network links are possible connections. These limits affect how someone should read the charts.'),
  ('heading', 'Main findings and next steps'),
  ('body',
   'The search, starting-view buttons, and details panel give people useful ways into the dashboard. The '
   'main changes to consider are clearer messages for empty results, easier ways to spot and remove filters, '
   'and better cues for clickable charts. Dates and explanations of uncertain links should stay close to the '
   'data they describe.'),
  ('body',
   'Before the final demonstration, the team should try these tasks with people from the three backgrounds. '
   'Record whether they reach the right answer, how long it takes, where they ask for help, and what they '
   'say is confusing. Ask them to explain a chart in their own words. That would show whether they '
   'understand it, rather than just whether they can click through it.'),
  ('body',
   'This role-play points to things worth testing. It does not show how real people performed. If the bonus '
   'assignment requires actual participants, the team will need to replace these sample reviews with '
   'feedback from those sessions.')]]
