# 12 posts, four weeks, written to paste

Rules baked into every one of these:

- First line is under 40 characters. That is where the feed cuts on mobile.
- One idea, short lines, white space. 800–1,500 characters.
- No links. No "comment YES". No hashtag stuffing — 0 to 2 niche tags at the bottom.
- Ends on a question a reader can answer in one line. That question is what earns the comment,
  and comments are what extend the reach.
- First person, plain words. If a line sounds like a brochure, cut it.

`[fill]` means a real fact only you have. Fill it before posting — do not post the placeholder, and
do not let me invent it for you.

Publishing routine, every time: post 8:00–9:30 EAT, then stay on LinkedIn for 90 minutes and reply to
everything. Then post **one** comment of your own under the post adding a detail you left out — not a
link, not "thoughts?".

---

## Week 1 — foundation

### Post 1 · Tuesday · Story (text only)

```
Double bookings aren't bad luck.

Every agency I have talked to in Nairobi has the same story.

A booking comes in on Airbnb at 11pm. Someone screenshots it into a group chat. In the morning
another guest books the same nights on Booking.com, because the calendar on that side never heard
about the first one.

Then the apology, the refund, the review.

Nobody is careless in that story. The system is.

Two calendars, one group chat, and a person in the middle trying to be the database.

So I built the boring version of the fix first: one calendar, and it refuses.

Not a red warning you can click past. The overlap does not save. The second booking cannot exist
next to the first one, whoever is typing and however fast they are typing it.

That is it. That is the whole feature. It took longer than I expected, because "refuses" is easy to
say and hard to guarantee.

What does your team do when two channels sell the same night?

#ShortTermRentals #PropertyManagement
```

*Why it works:* a scene, not a claim. "Nobody is careless in that story" removes the reader's
defensiveness, which is what makes an agency owner comment instead of scroll.

---

### Post 2 · Wednesday · Carousel (build the PDF from `carousels.md` #1)

Caption to post with the document:

```
Five things that quietly eat a Nairobi agency's week.

I asked. These came back in almost the same order every time.

1. Two calendars that do not talk to each other.
2. A cleaning job that lives in a WhatsApp group.
3. A guest question answered twice, by two people, differently.
4. An owner statement rebuilt by hand at the end of the month.
5. A photo of a clean flat that nobody can find three weeks later.

None of these are hard problems. They are just nobody's job, so they become everybody's evening.

Swipe through for what each one actually costs, and the smallest fix for it.

Which of the five is yours right now?

#PropertyManagement #ShortTermRentals
```

---

### Post 3 · Thursday · Proof (screen recording, 40–60 seconds)

```
I tried to double-book my own app. It would not let me.

Same property. Same nights. A different channel, a different guest name.

[describe exactly what the screen shows, in one line per step]

1. I picked the dates that were already sold.
2. The form came back with the clash named: which booking, which dates.
3. Nothing saved. No booking, no ghost on the calendar.

The interesting part is not the form. It is that the rule sits in the database, not in the screen.
So it holds when the booking comes from a sync, from an import, or from someone with two tabs open.

I would rather the app be rude to me than apologise to a guest.

If you run more than one channel, what is your current defence against this?

#ShortTermRentals
```

*Record it with the operating system's screen recorder, no audio, captions burned in. Captions are
not optional — most people watch muted.*

---

## Week 2 — rhythm

### Post 4 · Tuesday · Insight (text)

```
Your cleaners' group chat is a bad project manager.

It has no memory. It has no order. It cannot tell you who is going where tomorrow at 6am.

But it is free, it is already installed, and everyone answers in it. So it becomes the operations
system by default.

The failure is quiet. A job gets assigned in a voice note. Someone reads it, someone else does not.
The flat gets cleaned late, or not at all, and the first person to find out is the guest.

What I did about it is unglamorous: every arrival creates a job.

Not a message. A job, with a date, a window, an address, and a checklist. It can be assigned to a
named cleaner. It cannot be marked done without photos attached.

The group chat still exists. It is just no longer where the work is tracked.

How does your team hand out cleaning jobs today — chat, sheet, or something else?

#PropertyManagement #ShortTermRentals
```

---

### Post 5 · Wednesday · Story (text)

```
The owner wants a statement. It's Friday, 4pm.

So someone opens last month's spreadsheet, copies it, and starts hunting.

Three booking exports. A bank statement. The M-Pesa messages. Two receipts in an email thread from
the 14th. A refund nobody wrote down.

Four hours later the statement goes out. It is close. Probably right.

Then, on Monday, a receipt turns up that should have been on it.

Now the number you sent is wrong, and the owner has already read it. That is not an accounting
problem. That is a trust problem, and it is much more expensive.

The version I built works the other way round. Every booking, expense and fee is written to a ledger
as it happens. The statement is not rebuilt at the end of the month — it is a view of what already
happened. When you approve it, it freezes: nothing posted afterwards can move a figure the owner has
already seen. Reconciliation is a job with a name and a date, not a memory.

How long does your month-end statement take, honestly?

#PropertyManagement
```

---

### Post 6 · Thursday · Myth-bust (text)

```
Most agencies don't have a staffing problem.

They have a records problem that looks like a staffing problem.

The same work gets done twice because two people cannot see the same thing. The same question gets
answered three times because it arrived in three places. Someone is hired to hold it all together,
and the moment they take leave, the week falls apart.

You can solve that with another person. It costs a salary, it hides the problem for a quarter, and
the new person inherits the same three spreadsheets.

Or you can make the record single. One calendar. One job per arrival. One inbox. One statement that
comes from the ledger instead of from memory.

I am not going to pretend software is free, or that it replaces a good operations person. It does
not. It just stops them being the database.

If you added someone in the last year, was it capacity, or was it chasing?

#PropertyManagement
```

---

## Week 3 — depth

### Post 7 · Tuesday · Build in public (text)

```
My first version of "no double bookings" was a lie.

It checked the calendar, then saved the booking. Two requests a second apart both passed the check,
and both saved. On my machine, with my one user, it never happened. I shipped it anyway.

Then I tried to break it on purpose, with two tabs and a slow connection.

Double booked. My own app. The exact thing I had written three posts about.

The fix was not a better screen, and it was not a nicer warning. It was moving the rule into the
database as a constraint, so the second write fails no matter what the app believes is true.

I now test it by trying to do the wrong thing on purpose, twice, at the same time.

Lesson, for anyone building anything with dates in it: a check before a save is a wish. A constraint
is a guarantee.

What is the one rule in your business that only exists as a person's habit?

#BuildInPublic
```

---

### Post 8 · Wednesday · Short video (60 seconds, talking head, captions)

Script:

```
Hook (0–3s): "This is what a double booking costs."
(4–25s): Show the two calendars side by side. "Two channels, one flat, same three nights.
Each tool thinks it is right."
(26–45s): Cut to the app refusing it. "One calendar, and the rule lives in the database.
The second booking does not save. It tells you which booking it clashes with."
(46–60s): "You cannot apologise your way out of a double booking. You can only stop it.
What is your setup today?"
```

Caption:

```
Two calendars, one flat, same three nights.

The expensive part is not the refund. It is the review, and the owner asking what happened.

Shown here: demo data, deliberately clashing.

#ShortTermRentals
```

*Say "demo data" in the video and in the caption. Every time. It is the difference between a demo
and a claim, and agency owners can smell the difference.*

---

### Post 9 · Thursday · Teardown (multi-image, 3 screenshots)

```
Three screens, one question: can you tell me what this flat earned last month without opening a
spreadsheet?

[Screen 1 — the calendar]
What I look at first: are the nights that are sold the nights that are blocked? If those two ever
disagree, everything downstream is wrong.

[Screen 2 — the ledger]
Every line has a date, an amount, a category and the person or channel it came from. Nothing is
typed in twice. Nothing is "adjusted" quietly.

[Screen 3 — the statement]
Lines, fees, net to owner. Built from the ledger, frozen on approval. So the number you sent on
Friday is still the number on the 30th.

Demo data in all three, on purpose.

If you had to answer that question right now, for a flat you manage — how long would it take you?

#PropertyManagement
```

---

## Week 4 — the ask

### Post 10 · Tuesday · List (text)

```
Three jobs that don't belong in WhatsApp.

1. Assigning a turnover.
It needs a date, a window, an address and a name. WhatsApp gives you a timestamp and a hope.

2. Proving a flat was cleaned.
A "done ✔" is a claim. A photo with a time on it is a record. When a guest complains, you want the
second one.

3. Telling an owner what their flat earned.
That is arithmetic over records, not a conversation. If it arrives as a screenshot, it is not
verifiable, and neither are you.

Keep WhatsApp. It is good at being fast and human. Just stop asking it to be the system of record.

Which of the three is still in your group chat?

#PropertyManagement #ShortTermRentals
```

---

### Post 11 · Wednesday · Build in public (text)

```
Two things I got wrong building HostSync, before I got them right.

One: I built the calendar first, the statement last.
Wrong order. The statement is what the owner actually judges you on, and it tells you which records
you must capture at the start. If I had built the ledger first, the calendar would have been simpler.

Two: I let a job be marked "done" without photos.
It felt like friction. It was the only thing standing between a tidy dashboard and a clean flat. Now
photos are required, and the dashboard is honest.

Both mistakes were cheap to fix because the app had no customers yet. Both would have been expensive
three months later.

I am setting up a small number of founding agencies myself, partly so I can watch the third mistake
happen before it gets expensive.

If you have built an operations tool: what did you build in the wrong order?

#BuildInPublic
```

---

### Post 12 · Thursday · Offer (text — this is the 10%)

```
I am taking on five founding agencies in Nairobi.

Not a launch. Five, because I set each one up myself and I want to be able to answer the phone.

What it is: one place for the calendar, a cleaning job per arrival with photos required, one guest
inbox, and an owner statement built from an append-only ledger that freezes when you approve it.
Multi-channel dates sync by iCal, so the calendar you already use stays the source for bookings.

What I ask: 20 minutes on your current setup before I show you anything. If it does not fit, I will
say so — I would rather lose the fit than carry a bad one for a year.

If you run a portfolio in Nairobi, Mombasa or Kisumu and the month-end statement is the part you
dread, message me. Tell me what you use today and I will tell you honestly whether this helps.

Demo data shown in everything I post, so you can see the shape of it without me dressing it up.

#PropertyManagement #ShortTermRentals
```

*When people message after this post, use `dm-scripts.md` script 3. Do not send the site link in the
first reply — offer the 20 minutes and ask about their stack.*

---

## After the 12

Week 5 onward: one format wins. Look at `tracker.csv`. Whichever of carousel / text story / proof
got the best impressions-per-follower, do that twice as often. Keep the same three-per-week rhythm.
Never post twice in one day, even when something good happens — save the second one for tomorrow.
