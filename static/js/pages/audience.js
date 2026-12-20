// Channel → Audience (/channel#audience): who watches, where they come from, what they search.

function audienceHTML() {
  const pct = (n, total) => total ? (n / total * 100).toFixed(1) + "%" : "–";
  const trafficTotal = (myChannel.traffic || []).reduce((a, r) => a + r.views, 0);
  const ages = {}, genders = {};
  (myChannel.age_gender || []).forEach(r => {
    ages[r.ageGroup.replace("age", "")] = (ages[r.ageGroup.replace("age", "")] || 0) + r.viewerPercentage;
    genders[r.gender] = (genders[r.gender] || 0) + r.viewerPercentage;
  });
  const watched = new Set(appState.channels.map(c => c.id));
  return `${meHead()}
  <div class="row r-two">
    <div class="box t-sky"><div class="box-h"><h2>What they search</h2>${rb("search_terms")}<small>YouTube search terms · last ${myChannel.profile_days} days</small></div>
      ${myChannel.search_terms ? bars(myChannel.search_terms.slice(0, 15), r => r.insightTrafficSourceDetail, r => r.views) : unavailable("search_terms")}</div>
    <div class="box"><div class="box-h"><h2>Where views come from</h2>${rb("traffic")}<small>last ${myChannel.profile_days} days</small></div>
      ${myChannel.traffic ? bars(myChannel.traffic.slice(0, 9), r => TRAFFIC[r.insightTrafficSourceType] || r.insightTrafficSourceType,
        r => r.views, n => pct(n, trafficTotal)) : unavailable("traffic")}</div>
    <div class="box"><div class="box-h"><h2>Channels your viewers watch</h2>${rb("suggested_from")}<small>their videos send viewers to you</small></div>
      ${myChannel.suggested_from ? (myChannel.suggested_from.length ? myChannel.suggested_from.slice(0, 10).map(c => `<div class="wrow">
        <a class="wname" href="https://www.youtube.com/channel/${c.channel_id}" target="_blank" rel="noopener"
          title="Open ${esc(c.title)} on YouTube">${esc(c.title)} ↗</a>${subsPill(c.subscribers)}
        ${watched.has(c.channel_id) ? `<span class="pill">On watchlist</span>`
          : `<button data-add-ch="${c.channel_id}">Add to watchlist</button>`}
        <span class="wmeta">Sent ${fmt(c.views)} views from ${c.videos.length} video${c.videos.length > 1 ? "s" : ""}, e.g. “${esc(c.videos[0].title)}”</span>
      </div>`).join("") : `<p class="hint">No suggested-video traffic yet.</p>`) : unavailable("suggested_from")}</div>
    <div class="box t-lemon"><div class="box-h"><h2>Who's watching</h2>${rb("audience")}<small>last ${myChannel.profile_days} days</small></div>
      ${myChannel.age_gender ? `<div class="subhead">Age</div>${bars(Object.entries(ages).map(([a, p]) => ({ a, p })), r => r.a, r => r.p, n => n.toFixed(1) + "%")}
        <div class="subhead">Gender</div>${bars(Object.entries(genders).map(([g, p]) => ({ g, p })), r => ({ genderUserSpecified: "other", user_specified: "other" })[r.g] || r.g, r => r.p, n => n.toFixed(1) + "%")}`
        : unavailable("audience")}
      ${myChannel.countries ? `<div class="subhead">Top countries</div>${bars(myChannel.countries, r => countryName(r.country), r => r.views)}` : ""}</div>
  </div>`;
}

PAGES.audience = audienceHTML;
