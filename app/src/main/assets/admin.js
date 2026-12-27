(function () {
  "use strict";

  let DEFAULT_EMAIL = "Administrator";
  const AUDIT_KEY = "fosch-admin-audit";
  const LOGO_KEY = "fosch-brand-logos";
  let authenticated = false;
  let activeTab = "submissions";
  // All Submissions filter state is kept inside this admin module. These
  // values must exist before dashboardMarkup() builds the all-submissions view.
  let allFilterMode = "all";
  let allFilterText = "";
  let selectedBrandFilter = "";
  let allFilterCountry = "";
  let allFilterApplied = false;
  let editingRef = null;
  let pendingMedia = null;
  let auditLog = [];
  let remoteAuditLog = [];
  const NUTRITION_FIELDS = [
    {key:"energy",label:"Energy"},{key:"protein",label:"Protein"},{key:"gluten",label:"Gluten"},
    {key:"fatTotal",label:"Fat total",subsectionLabel:"Fat breakdown"},{key:"saturated",label:"Saturated",parent:"fatTotal"},{key:"trans",label:"Trans",parent:"fatTotal"},
    {key:"polyunsaturated",label:"Polyunsaturated",parent:"fatTotal"},{key:"monounsaturated",label:"Monounsaturated",parent:"fatTotal"},
    {key:"carbohydrate",label:"Carbohydrate"},{key:"sugars",label:"Sugar",subsectionLabel:"Sugar breakdown"},{key:"naturalSugar",label:"Natural Sugar",parent:"sugars"},{key:"addedSugar",label:"Added Sugar",parent:"sugars"},
    {key:"lactose",label:"Lactose",parent:"sugars"},{key:"galactose",label:"Galactose",parent:"sugars"},{key:"dietaryFibre",label:"Dietary fibre"},{key:"prebioticFibre",label:"Prebiotic fibre"},
    {key:"cholesterol",label:"Cholesterol"},
    {key:"sodium",label:"Sodium",category:"Minerals"},{key:"potassium",label:"Potassium",category:"Minerals"},{key:"calcium",label:"Calcium",category:"Minerals"},
    {key:"phosphorus",label:"Phosphorus",category:"Minerals"},{key:"magnesium",label:"Magnesium",category:"Minerals"},{key:"iron",label:"Iron",category:"Minerals"},{key:"zinc",label:"Zinc",category:"Minerals"},
    {key:"copper",label:"Copper",category:"Minerals"},{key:"manganese",label:"Manganese",category:"Minerals"},{key:"selenium",label:"Selenium",category:"Minerals",microgram:true},{key:"iodine",label:"Iodine",microgram:true,category:"Minerals"},{key:"caffeine",label:"Caffeine"},
    {key:"vitaminA",label:"Vitamin A",category:"Vitamins",microgram:true},{key:"vitaminB1",label:"Vitamin B1 (Thiamin)",category:"Vitamins"},
    {key:"vitaminB2",label:"Vitamin B2 (Riboflavin)",category:"Vitamins"},{key:"vitaminB3",label:"Vitamin B3 (Niacin)",category:"Vitamins"},
    {key:"vitaminB5",label:"Vitamin B5 (Pantothenic acid)",category:"Vitamins"},{key:"vitaminB6",label:"Vitamin B6",category:"Vitamins"},
    {key:"vitaminB9",label:"Vitamin B9 (Folate)",category:"Vitamins",microgram:true},{key:"vitaminB12",label:"Vitamin B12",category:"Vitamins",microgram:true},
    {key:"vitaminC",label:"Vitamin C",category:"Vitamins"},{key:"vitaminD",label:"Vitamin D",category:"Vitamins",microgram:true},
    {key:"vitaminE",label:"Vitamin E",category:"Vitamins"},{key:"vitaminK",label:"Vitamin K",category:"Vitamins",microgram:true},
    {key:"biotin",label:"Biotin (B7)",category:"Vitamins",microgram:true},
    {key:"taurine",label:"Taurine",category:"Additional components"},{key:"glucuronolactone",label:"Glucuronolactone",category:"Additional components"},
    {key:"gingerExtract",label:"Ginger extract",category:"Plant extracts"},{key:"greenTeaExtract",label:"Green tea extract",category:"Plant extracts"},{key:"guaranaSeedExtract",label:"Guarana seed extract",category:"Plant extracts"},
    {key:"liveCultures",label:"Live cultures",noDI:true,category:"Cultures / microorganisms"},{key:"probioticStrains",label:"Probiotic strains / microorganisms",noDI:true,category:"Cultures / microorganisms"}
  ];
  function formatAdminDateTime(value){
    const date=value instanceof Date?value:new Date(value);
    if(!value||Number.isNaN(date.getTime()))return "Date unavailable";
    const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    const dateOptions={day:"2-digit",month:"2-digit",year:"numeric"};
    const timeOptions={hour:"2-digit",minute:"2-digit",hourCycle:"h23"};
    if(zone){dateOptions.timeZone=zone;timeOptions.timeZone=zone}
    return new Intl.DateTimeFormat("en-GB",dateOptions).format(date)+" · "+new Intl.DateTimeFormat("en-GB",timeOptions).format(date);
  }
  function adminTextValue() {
    for (let i = 0; i < arguments.length; i++) {
      const value = arguments[i];
      if (value === null || value === undefined) continue;
      if (typeof value === "string") {
        if (!value.trim()) continue;
        return value.trim();
      }
      return value;
    }
    return "";
  }
  // Ingredient values have existed as plain text and, in a few older/partial
  // records, as arrays or objects. Empty structured values must never mask a
  // populated value in another part of the submission.
  function adminIngredientText(value, depth) {
    if (value === null || value === undefined || depth > 5) return "";
    if (typeof value === "string" || typeof value === "number") return String(value).trim();
    if (Array.isArray(value)) {
      return value.map(function (entry) { return adminIngredientText(entry, (depth || 0) + 1); })
        .filter(Boolean).join(", ");
    }
    if (typeof value !== "object") return "";
    const keys = [
      "ingredients", "ingredientList", "ingredient_list", "ingredientsList", "ingredients_list",
      "ingredientsText", "ingredients_text", "ingredientText", "ingredient_text",
      "fullIngredientList", "full_ingredient_list", "rawIngredients", "raw_ingredients",
      "ingredientDetails", "ingredient_details", "text", "rawText", "raw_text", "raw",
      "value", "display", "content", "ingredient", "ingredientName", "ingredient_name",
      "name", "items", "entries", "list", "values"
    ];
    for (let i = 0; i < keys.length; i++) {
      if (!Object.prototype.hasOwnProperty.call(value, keys[i])) continue;
      const text = adminIngredientText(value[keys[i]], (depth || 0) + 1);
      if (text) return text;
    }
    return "";
  }
  function adminIngredientValue() {
    for (let i = 0; i < arguments.length; i++) {
      const text = adminIngredientText(arguments[i], 0);
      if (text) return text;
    }
    return "";
  }
  function adminProductIngredientValue(product) {
    if (!product || typeof product !== "object" || Array.isArray(product)) {
      return adminIngredientText(product, 0);
    }
    return adminIngredientValue(
      product.ingredients, product.ingredientList, product.ingredient_list,
      product.ingredientsList, product.ingredients_list, product.ingredientsText,
      product.ingredients_text, product.ingredientText, product.ingredient_text,
      product.fullIngredientList, product.full_ingredient_list,
      product.rawIngredients, product.raw_ingredients,
      product.ingredientDetails, product.ingredient_details
    );
  }
  function adminProductRecord(record) {
    const source = record && typeof record === "object" ? record : {};
    const original = source.originalProduct && typeof source.originalProduct === "object"
      ? source.originalProduct
      : (source.original_product && typeof source.original_product === "object" ? source.original_product : {});
    const nested = source.suggestedProduct && typeof source.suggestedProduct === "object"
      ? source.suggestedProduct
      : (source.suggested_product && typeof source.suggested_product === "object"
        ? source.suggested_product
        : (source.product && typeof source.product === "object" ? source.product
          : (source.productData && typeof source.productData === "object" ? source.productData
            : (source.product_data && typeof source.product_data === "object" ? source.product_data : {}))));
    const merged = Object.assign({}, original, source, nested);
    // A blank field in a newer suggestion must not hide a populated legacy/original value.
    [
      "name", "brand", "barcode", "sizeLabel", "size", "ingredients", "cultures",
      "country", "countryCode", "country_code", "producedIn", "madeIn", "origin",
      "countryOfOrigin", "brandLogoUrl", "officialPhoto", "productKey"
    ].forEach(function (key) {
      if (key !== "ingredients") merged[key] = adminTextValue(nested[key], source[key], original[key]);
    });
    merged.ingredients = adminIngredientValue(
      adminProductIngredientValue(nested),
      adminProductIngredientValue(source),
      adminProductIngredientValue(original)
    );
    ["officialPhotos", "producedInCountries"].forEach(function (key) {
      const values = [nested[key], source[key], original[key]];
      const populated = values.find(function (value) {
        return Array.isArray(value) && value.length > 0;
      });
      if (populated) merged[key] = populated;
      else if (!Array.isArray(merged[key])) merged[key] = [];
    });
    const nutritionValues = [nested.nutrition, source.nutrition, original.nutrition];
    const nutrition = nutritionValues.find(function (value) {
      return value && typeof value === "object" && Object.keys(value).length > 0;
    });
    if (nutrition) merged.nutrition = nutrition;
    return merged;
  }
  function nutritionProduct(record){return adminProductRecord(record);}
  function normaliseAdminMicrogramUnitText(value){
    return String(value==null?"":value).replace(/(^|[^A-Za-z])(?:mcg|ug|micrograms?|microgrammes?)\b/gi,"$1µg").replace(/[μµ]\s*g\b/gi,"µg");
  }
  function normaliseAdminQuantityValues(value){
    const result={...(value&&typeof value==="object"&&!Array.isArray(value)?value:{})};
    Object.keys(result).forEach(key=>{result[key]=normaliseAdminMicrogramUnitText(result[key]);});
    return result;
  }
  function normaliseAdminNutrition(value){
    const n=value&&typeof value==="object"&&!Array.isArray(value)?value:{};
    return {servings:String(n.servings==null?"":n.servings),servingSize:String(n.servingSize==null?"":n.servingSize),
      perServing:normaliseAdminQuantityValues(n.perServing),
      dailyIntakePerServing:n.dailyIntakePerServing&&typeof n.dailyIntakePerServing==="object"?n.dailyIntakePerServing:{},
      per100g:normaliseAdminQuantityValues(n.per100g),
      autoPer100g:n.autoPer100g&&typeof n.autoPer100g==="object"?n.autoPer100g:{}};
  }
  function adminNutritionBasisLabel(value){const match=String(value||"").trim().match(/^[0-9]+(?:[.,][0-9]+)? *(?:ml|millilitres?|milliliters?)$/i);return match?"100 mL":"100 g"}
  function adminNutritionPopulated(n,f){
    return !!(String(n.perServing[f.key]||"").trim()||String(n.dailyIntakePerServing[f.key]||"").trim()||String(n.per100g[f.key]||"").trim());
  }
  function adminNutritionViewRow(f,n){
    return "<div class=\"admin-nutrition-row\"><b class=\""+(f.parent?"admin-sub-nutrient":"admin-parent-nutrient")+"\">"+esc(f.label)+"</b><span>"+esc(n.perServing[f.key]||"—")+"</span><span>"+(f.noDI?"Not applicable":esc(n.dailyIntakePerServing[f.key]||"—"))+"</span><span>"+esc(n.per100g[f.key]||"—")+"</span></div>";
  }
  function adminNutritionEditRow(f,n){
    return "<div class=\"admin-nutrition-edit-row\"><b class=\""+(f.parent?"admin-sub-nutrient":"admin-parent-nutrient")+"\">"+esc(f.label)+"</b>"+
      "<input class=\"field\" id=\"adminNutritionServing_"+f.key+"\" aria-label=\""+esc(f.label)+" per serving\" value=\""+esc(n.perServing[f.key]||"")+"\" placeholder=\"Per serving\">"+
      "<input class=\"field\" id=\"adminNutritionDI_"+f.key+"\" aria-label=\""+esc(f.label)+" daily intake\" value=\""+esc(n.dailyIntakePerServing[f.key]||"")+"\" placeholder=\""+(f.noDI?"Not applicable":"% DI")+"\" "+(f.noDI?"disabled":"")+">"+
      "<input class=\"field\" id=\"adminNutrition100g_"+f.key+"\" data-auto-filled=\""+(n.autoPer100g&&n.autoPer100g[f.key]?"true":"false")+"\" aria-label=\""+esc(f.label)+" per "+adminNutritionBasisLabel(n.servingSize)+"\" value=\""+esc(n.per100g[f.key]||"")+"\" placeholder=\"Per "+adminNutritionBasisLabel(n.servingSize)+"\"></div>";
  }
  function adminNutritionGroupedRows(n,editMode){
    const categories=Array.from(new Set(NUTRITION_FIELDS.filter(function(f){return f.category}).map(function(f){return f.category})));
    const regular=NUTRITION_FIELDS.filter(function(f){return !f.parent&&!f.category}).map(function(f){
      const children=NUTRITION_FIELDS.filter(function(child){return child.parent===f.key});
      const visibleChildren=editMode?children:children.filter(function(child){return adminNutritionPopulated(n,child)});
      const hasChildren=children.length&&(editMode||visibleChildren.length);
      const parentVisible=editMode||adminNutritionPopulated(n,f)||visibleChildren.length;
      const parentRow=parentVisible?(editMode?adminNutritionEditRow(f,n):adminNutritionViewRow(f,n)):"";
      const childRows=visibleChildren.map(function(child){return editMode?adminNutritionEditRow(child,n):adminNutritionViewRow(child,n)}).join("");
      if(hasChildren)return "<details class=\"admin-nutrition-subgroup\"><summary><div class=\"admin-nutrition-parent-row\">"+parentRow+"</div></summary><div class=\"admin-nutrition-subgrid\">"+childRows+"</div></details>";
      return parentRow;
    }).join("");
    const grouped=categories.map(function(category){
      const fields=NUTRITION_FIELDS.filter(function(f){return f.category===category});
      const visible=editMode?fields:fields.filter(function(f){return adminNutritionPopulated(n,f)});
      if(!visible.length)return "";
      const rows=visible.map(function(f){return editMode?adminNutritionEditRow(f,n):adminNutritionViewRow(f,n)}).join("");
      return "<details class=\"admin-nutrition-subgroup admin-nutrition-category\"><summary>"+esc(category)+"</summary><div class=\"admin-nutrition-subgrid\">"+rows+"</div></details>";
    }).join("");
    return regular+grouped;
  }
  function nutritionMarkup(record){
    const product=nutritionProduct(record);
    const n=normaliseAdminNutrition(product.nutritionInfo||product.nutrition||(record&&(record.nutritionInfo||record.nutrition)));
    const populated=NUTRITION_FIELDS.filter(function(f){return adminNutritionPopulated(n,f)});
    if(!n.servings&&!n.servingSize&&!populated.length)return "";
    const rows=adminNutritionGroupedRows(n,false);
    return "<details class=\"admin-nutrition\"><summary>Nutrition information ("+populated.length+" nutrients)</summary>"+
      (n.servings?"<small>Servings: "+esc(n.servings)+"</small>":"")+(n.servingSize?"<small>Serving size: "+esc(n.servingSize)+"</small>":"")+
      (rows?"<div class=\"admin-nutrition-grid\"><b>Nutrient</b><b>Per serving</b><b>% DI</b><b>Per "+adminNutritionBasisLabel(n.servingSize)+"</b>"+rows+"</div>":"")+"</details>";
  }
  function nutritionEditorMarkup(product){
    const n=normaliseAdminNutrition(product&&(product.nutritionInfo||product.nutrition));
    const rows=adminNutritionGroupedRows(n,true);
    return "<details class=\"admin-nutrition admin-nutrition-editor\"><summary>Edit nutrition information</summary>"+
      "<label for=\"adminNutritionServings\">Servings</label><input class=\"field\" id=\"adminNutritionServings\" value=\""+esc(n.servings)+"\">"+
      "<label for=\"adminNutritionServingSize\">Serving size</label><input class=\"field\" id=\"adminNutritionServingSize\" value=\""+esc(n.servingSize)+"\">"+
      "<div class=\"nutrition-disclaimer\"><b>RDI is different from %DI.</b> RDI means Recommended Dietary Intake; %DI means percentage of the Daily Intake reference value for a serving. They are not interchangeable. Do not enter an RDI value in the %DI column.</div>"+
      "<div class=\"admin-nutrition-edit-grid\"><b>Nutrient</b><b>Per serving</b><b>% DI</b><b>Per "+adminNutritionBasisLabel(n.servingSize)+"</b>"+rows+"</div>"+
      "<small>For micrograms, type mcg or ug if you cannot enter µg; FOSCH displays µg without changing the amount. Keep the printed units; FOSCH does not calculate missing values.</small></details>";
  }
  function readAdminNutritionFromForm(){
    const val=id=>{const el=document.getElementById(id);return el?String(el.value||"").trim():"";};
    const n={servings:val("adminNutritionServings"),servingSize:val("adminNutritionServingSize"),perServing:{},dailyIntakePerServing:{},per100g:{},autoPer100g:{}};
    NUTRITION_FIELDS.forEach(f=>{n.perServing[f.key]=normaliseAdminMicrogramUnitText(val("adminNutritionServing_"+f.key));n.dailyIntakePerServing[f.key]=f.noDI?"":val("adminNutritionDI_"+f.key);n.per100g[f.key]=normaliseAdminMicrogramUnitText(val("adminNutrition100g_"+f.key));const field=document.getElementById("adminNutrition100g_"+f.key);n.autoPer100g[f.key]=!!(field&&field.dataset.autoFilled==="true");});
    const has=!!(n.servings||n.servingSize||NUTRITION_FIELDS.some(f=>n.perServing[f.key]||n.dailyIntakePerServing[f.key]||n.per100g[f.key]));
    return has?n:null;
  }
  try {
    const stored = JSON.parse(localStorage.getItem(AUDIT_KEY) || "[]");
    if (Array.isArray(stored)) auditLog = stored;
  } catch (ignored) {}

  function urlArg(value) { return encodeURIComponent(String(value || "")).replace(/\'/g, "%27"); }
  function safeId(value) {
    return String(value || "").replace(/[^a-zA-Z0-9_-]/g, "");
  }
  function requireAdmin() {
    if (authenticated) return true;
    page = "adminLogin";
    render();
    return false;
  }
  function ensureRecordIds() {
    let changed = false;
    [contributions, correctionReports].forEach(function (records) {
      if (!Array.isArray(records)) return;
      records.forEach(function (record) {
        if (!record.id) {
          record.id = makeDraftId();
          changed = true;
        }
      });
    });
    if (changed) persistRecords();
  }
  function persistRecords() {
    try {
      localStorage.setItem("fosch-contrib", JSON.stringify(contributions.filter(function (record) { return !record._foschRemote; })));
      localStorage.setItem("fosch-corrections", JSON.stringify(correctionReports.filter(function (record) { return !record._foschRemote; })));
      return true;
    } catch (error) {
      alert("FOSCH could not save these admin changes on this device. Check available storage and try again.");
      return false;
    }
  }
  function writeAudit(action, kind, id, label, reason, details) {
    auditLog.unshift({
      id: makeDraftId(),
      at: new Date().toISOString(),
      actor: DEFAULT_EMAIL,
      action: String(action || ""),
      recordType: String(kind || ""),
      recordId: String(id || ""),
      recordLabel: String(label || ""),
      reason: String(reason || ""),
      details: String(details || "")
    });
    auditLog = auditLog.slice(0, 500);
    try { localStorage.setItem(AUDIT_KEY, JSON.stringify(auditLog)); }
    catch (error) { alert("The admin action was applied, but the audit log could not be saved. Free some device storage."); }
    if (window.FOSCHCloud && window.FOSCHCloud.isAdmin()) {
      window.FOSCHCloud.logAdminEvent(String(action || "Admin action"), {
        recordType: String(kind || ""), recordId: String(id || ""), recordLabel: String(label || ""),
        reason: String(reason || ""), details: String(details || "")
      }).catch(function (error) { console.warn("FOSCH audit sync failed:", error); });
    }
  }
  function getItems() {
    ensureRecordIds();
    const items = [];
    function stillNeedsReview(record) {
      if (!record) return false;
      if (record._foschRemote) return String(record.status || "").toLowerCase() === "pending-cloud";
      if (record.cloudSyncStatus === "synced" && record.cloudSubmissionId) return false;
      const status = String(record.status || "").toLowerCase();
      if (status.indexOf("rejected") === 0) return false;
      // Older builds could mark a device-only draft approved locally. Keep it
      // visible until it is uploaded; that local flag is not a shared approval.
      return status.indexOf("approved") !== 0 || status === "approved-local";
    }
    (Array.isArray(contributions) ? contributions : []).forEach(function (record) {
      if (stillNeedsReview(record)) items.push({ kind: "product", id: String(record.id), record: record });
    });
    (Array.isArray(correctionReports) ? correctionReports : []).forEach(function (record) {
      if (stillNeedsReview(record)) items.push({ kind: "correction", id: String(record.id), record: record });
    });
    return items.sort(function (a, b) {
      return String(b.record.date || "").localeCompare(String(a.record.date || ""));
    });
  }

  function getAllItems() {
    ensureRecordIds();
    const items = [];
    function addRecords(records,kind) {
      (Array.isArray(records)?records:[]).forEach(function(record) {
        if(!record)return;
        // A synced local draft is represented by its canonical remote row.
        if(!record._foschRemote&&record.cloudSyncStatus==="synced"&&record.cloudSubmissionId)return;
        items.push({kind:kind,id:String(record.id||""),record:record});
      });
    }
    addRecords(contributions,"product");
    addRecords(correctionReports,"correction");
    return items.sort(function(a,b){return String(b.record.date||"").localeCompare(String(a.record.date||""));});
  }

  async function publishLegacyAdminMedia(rows){
    if(!window.FOSCHCloud||!window.FOSCHCloud.isAdmin())return;
    const registry=brandLogoRegistry();let changed=false;
    for(const key of Object.keys(registry)){
      const entry=registry[key];if(!entry||!String(entry.dataUrl||"").startsWith("data:image/")||entry.publicUrl)continue;
      try{
        const brand=entry.brand||key,objectPath=window.FOSCHCloud.brandLogoPath(brand);
        const url=await window.FOSCHCloud.uploadPublicMedia(objectPath,entry.dataUrl);
        await window.FOSCHCloud.registerBrandLogo(brand,objectPath);
        registry[key]=Object.assign({},entry,{publicUrl:url,updatedAt:new Date().toISOString()});changed=true;
      }
      catch(error){console.warn("FOSCH could not publish an older brand logo yet:",error)}
    }
    if(changed){try{localStorage.setItem(LOGO_KEY,JSON.stringify(registry))}catch(ignored){}}
    for(const row of (Array.isArray(rows)?rows:[])){
      if(!row||row.status!=="approved"||!row.id||!row.payload||typeof row.payload!=="object")continue;
      const payload=row.payload,isCorrection=payload.suggestedProduct&&typeof payload.suggestedProduct==="object";
      const product=isCorrection?payload.suggestedProduct:payload,photos=recordPhotos(product);
      if(!photos.some(photo=>photo.startsWith("data:image/")))continue;
      const published=[];
      try{
        for(const photo of photos){const url=photo.startsWith("data:image/")?await window.FOSCHCloud.uploadProductPhoto(photo,row.country_code||product.country||payload.country,row.barcode||product.barcode||payload.barcode):photo;if(url&&!published.includes(url)&&published.length<5)published.push(url)}
        const nextProduct=Object.assign({},product,{officialPhoto:published[0]||"",officialPhotos:published});
        const nextPayload=isCorrection?Object.assign({},payload,{suggestedProduct:nextProduct}):Object.assign({},payload,nextProduct);
        await window.FOSCHCloud.adminUpdateSubmission(row.id,{payload:nextPayload,audit_action:"official_product_media_published",audit_details:{media_count:published.length,migration:"public_product_media"}},"Published previously uploaded official product images for cross-device display.");
        row.payload=nextPayload;
      }catch(error){console.warn("FOSCH could not migrate an older official product image yet:",error)}
    }
  }

  let remoteRefreshPromise = null;
  let lastAdminForegroundRefreshAt = 0;
  let lastRemoteSnapshotSignature = "";
  let lastEvidencePhotoSignedAt = 0;
  let adminPollTimer = null;
  function startAdminPolling() {
    if (adminPollTimer) clearInterval(adminPollTimer);
    adminPollTimer = setInterval(async function () {
      if (!authenticated || !window.FOSCHCloud || !window.FOSCHCloud.isAdmin()) return;
      try {
        const changed = await refreshRemoteData();
        if (changed && authenticated && page === "adminDashboard") updateDashboardPanels();
      } catch (error) {
        console.warn("FOSCH admin background refresh failed:", error);
      }
    }, 15000);
  }
  function stopAdminPolling() {
    if (adminPollTimer) clearInterval(adminPollTimer);
    adminPollTimer = null;
  }
  async function refreshRemoteData() {
    if (!window.FOSCHCloud || !window.FOSCHCloud.isAdmin()) return false;
    if (remoteRefreshPromise) return remoteRefreshPromise;
    const operation = (async function () {
      const evidencePhotoRefreshDue = Date.now() - lastEvidencePhotoSignedAt > 50 * 60 * 1000;
      if (lastRemoteSnapshotSignature && typeof window.FOSCHCloud.getAdminRevision === "function") {
        const revision = await window.FOSCHCloud.getAdminRevision();
        if (revision === lastRemoteSnapshotSignature && !evidencePhotoRefreshDue) return false;
      }
      const response = await Promise.all([
        window.FOSCHCloud.listSubmissions(),
        window.FOSCHCloud.listAuditLog()
      ]);
      const snapshotSignature = JSON.stringify([
        (response[0] || []).map(function (row) { return [row.id, row.updated_at, row.status, row.rejection_reason, row.admin_note]; }),
        (response[1] || []).map(function (entry) { return [entry.id, entry.created_at]; })
      ]);
      if (snapshotSignature === lastRemoteSnapshotSignature && !evidencePhotoRefreshDue) return false;
      await publishLegacyAdminMedia(response[0] || []);
      // Build the replacement snapshot before changing visible state. A failed request
      // therefore leaves the last successful admin list intact.
      const photoPaths = [];
      (response[0] || []).forEach(function (row) {
        const payload = row.payload && typeof row.payload === "object" ? row.payload : {};
        const paths = Array.isArray(row.photo_paths) && row.photo_paths.length
          ? row.photo_paths
          : (Array.isArray(payload.photos) ? payload.photos : []);
        paths.forEach(function (path) {
          if (typeof path === "string" && photoPaths.indexOf(path) < 0) photoPaths.push(path);
        });
      });
      const photoUrlByPath = Object.create(null);
      let evidencePhotoSigningFailed = false;
      try {
        if (photoPaths.length && typeof window.FOSCHCloud.getSubmissionPhotoUrls === "function") {
          const signedPhotos = await window.FOSCHCloud.getSubmissionPhotoUrls(photoPaths);
          (Array.isArray(signedPhotos) ? signedPhotos : []).forEach(function (entry) {
            if (entry && entry.path && entry.url) photoUrlByPath[String(entry.path)] = String(entry.url);
          });
          evidencePhotoSigningFailed = photoPaths.length > 0 && Object.keys(photoUrlByPath).length === 0;
        }
      } catch (photoError) {
        evidencePhotoSigningFailed = true;
        console.warn("FOSCH admin could not load private submission evidence photos:", photoError);
      }
      // Renew every 50 minutes, but retry failed signing after about one minute.
      lastEvidencePhotoSignedAt = evidencePhotoSigningFailed
        ? Date.now() - 49 * 60 * 1000
        : Date.now();
      const remoteProducts = [];
      const remoteCorrections = [];
      (response[0] || []).forEach(function (row) {
        const payload = row.payload && typeof row.payload === "object" ? row.payload : {};
        // Accept every product-payload shape used by current and legacy submitters.
        // The JSON payload is the source of truth; table columns are denormalised fallbacks.
        const nestedProduct = [
          payload.suggestedProduct, payload.suggested_product, payload.product,
          payload.productData, payload.product_data
        ].find(function (candidate) {
          return candidate && typeof candidate === "object" && !Array.isArray(candidate);
        }) || {};
        const hasNestedProduct = Object.keys(nestedProduct).length > 0;
        const nestedField = function () {
          for (let i = 0; i < arguments.length; i++) {
            const value = arguments[i];
            if (value === null || value === undefined) continue;
            if (typeof value === "string") {
              if (!value.trim()) continue;
              return value.trim();
            }
            return value;
          }
          return "";
        };
        const productName = nestedField(nestedProduct.name, payload.name, row.product_name, payload.target);
        const productSize = nestedField(
          nestedProduct.sizeLabel, nestedProduct.size, payload.sizeLabel, payload.size, row.package_size
        );
        const originalProduct = payload.originalProduct && typeof payload.originalProduct === "object"
          ? payload.originalProduct
          : (payload.original_product && typeof payload.original_product === "object" ? payload.original_product : {});
        // The submitter's latest edited product payload is authoritative.
        // The table column is denormalised and may be stale on older records.
        // Keep it as a fallback, never ahead of the current payload.
        const ingredientText = adminIngredientValue(
          adminProductIngredientValue(nestedProduct),
          adminProductIngredientValue(payload),
          row.ingredients, row.ingredient_list,
          adminProductIngredientValue(originalProduct)
        );
        const rowPhotos = Array.isArray(row.photo_paths) && row.photo_paths.length
          ? row.photo_paths
          : (Array.isArray(payload.photos) ? payload.photos : []);
        const productBrand = nestedField(nestedProduct.brand, payload.brand, row.brand);
        const productBarcode = nestedField(nestedProduct.barcode, payload.barcode, row.barcode);
        const productCountry = nestedField(nestedProduct.country, payload.country, row.country_code);
        const mergedNestedProduct = Object.assign({}, nestedProduct, {
          brand: productBrand,
          name: productName,
          barcode: productBarcode,
          sizeLabel: productSize,
          ingredients: ingredientText,
          country: productCountry
        });
        const record = Object.assign({}, payload, {
          id: "cloud-" + String(row.id),
          _foschRemote: true,
          _remoteId: String(row.id),
          _remotePayload: payload,
          date: row.submitted_at || payload.date || "",
          status: row.status === "approved" ? "approved-cloud" : (row.status === "rejected" ? "rejected-cloud" : "pending-cloud"),
          rejectionReason: row.rejection_reason || "",
          adminNote: row.admin_note || "",
          barcode: productBarcode,
          brand: productBrand,
          name: productName,
          sizeLabel: productSize,
          packageCount: nestedField(nestedProduct.packageCount, payload.packageCount) ||
            (typeof window.FOSCHParsePackageCount === "function" ? window.FOSCHParsePackageCount(productSize) : null),
          ingredients: ingredientText,
          cultures: nestedField(nestedProduct.cultures, payload.cultures),
          country: productCountry,
          producedIn: nestedField(nestedProduct.producedIn, nestedProduct.madeIn, nestedProduct.origin, payload.producedIn, payload.madeIn, payload.origin),
          producedInCountries: Array.isArray(nestedProduct.producedInCountries) ? nestedProduct.producedInCountries : (Array.isArray(payload.producedInCountries) ? payload.producedInCountries : []),
          suggestedProduct: hasNestedProduct ? mergedNestedProduct : payload.suggestedProduct,
          photos: rowPhotos,
          evidencePhotoUrls: rowPhotos.map(function (path) { return photoUrlByPath[String(path)] || ""; }).filter(Boolean)
        });
        if (row.submission_type === "product") remoteProducts.push(record);
        else remoteCorrections.push(record);
      });
      const nextAudit = (response[1] || []).map(function (entry) {
        return {
          id: "remote-" + entry.id,
          at: entry.created_at,
          actor: entry.actor_email || "Administrator",
          action: entry.action || "Admin action",
          recordLabel: entry.client_record_id || "",
          reason: entry.reason || "",
          details: entry.details ? JSON.stringify(entry.details) : ""
        };
      });
      contributions = (Array.isArray(contributions) ? contributions : []).filter(function (record) { return !record._foschRemote; }).concat(remoteProducts);
      correctionReports = (Array.isArray(correctionReports) ? correctionReports : []).filter(function (record) { return !record._foschRemote; }).concat(remoteCorrections);
      remoteAuditLog = nextAudit;
      lastRemoteSnapshotSignature = snapshotSignature;
      return true;
    })();
    remoteRefreshPromise = operation;
    try {
      return await operation;
    } finally {
      if (remoteRefreshPromise === operation) remoteRefreshPromise = null;
    }
  }
  async function refreshDashboard() {
    if (!requireAdmin()) return false;
    try {
      const refreshed = await refreshRemoteData();
      if (refreshed && authenticated && page === "adminDashboard") updateDashboardPanels();
      return !!refreshed;
    } catch (error) {
      alert("The administrator list could not be refreshed. The last loaded list has been kept. " + String(error && error.message || error));
      return false;
    }
  }
  async function onAppForeground() {
    if (!authenticated || !window.FOSCHCloud || !window.FOSCHCloud.isAdmin() || page !== "adminDashboard") return false;
    const now = Date.now();
    if (now - lastAdminForegroundRefreshAt < 1800) return false;
    lastAdminForegroundRefreshAt = now;
    try {
      const refreshed = await refreshRemoteData();
      if (refreshed && authenticated && page === "adminDashboard") updateDashboardPanels();
      return !!refreshed;
    } catch (error) {
      // Keep the current snapshot on transient failures. The next foreground visit retries.
      console.warn("FOSCH admin dashboard refresh failed:", error);
      return false;
    }
  }

  function findItem(kind, id) {
    const records = kind === "product" ? contributions : correctionReports;
    if (!Array.isArray(records)) return null;
    const requested = String(id == null ? "" : id);
    let index = records.findIndex(function (record) {
      if (!record) return false;
      return String(record.id == null ? "" : record.id) === requested ||
        String(record._remoteId == null ? "" : record._remoteId) === requested ||
        (record._foschRemote && "cloud-" + String(record._remoteId || "") === requested);
    });

    // Compatibility for cards rendered by older builds, which removed punctuation
    // from IDs before placing them in inline action handlers. Only use this fallback
    // when it identifies exactly one record; never guess between collisions.
    if (index < 0) {
      const wanted = safeId(requested);
      const matches = [];
      records.forEach(function (record, candidateIndex) {
        if (!record) return;
        const ids = [record.id, record._remoteId,
          record._foschRemote ? "cloud-" + String(record._remoteId || "") : ""];
        if (ids.some(function (value) { return value != null && safeId(value) === wanted; })) {
          matches.push(candidateIndex);
        }
      });
      if (matches.length === 1) index = matches[0];
    }
    return index < 0 ? null : { kind: kind, id: String(records[index].id || requested), record: records[index], index: index, records: records };
  }
  function itemLabel(item) {
    const record = item && item.record || {};
    const product = adminProductRecord(record);
    if (item.kind === "correction") {
      const suggested = record.suggestedProduct && typeof record.suggestedProduct === "object"
        ? record.suggestedProduct
        : (record.product && typeof record.product === "object" ? record.product : {});
      return String(adminTextValue(suggested.name, record.product_name,
        record.originalProduct && record.originalProduct.name,
        record.name, correctionDraftProductName(record), "Product correction"));
    }
    return String(adminTextValue(product.name, record.product_name, record.name, "Unnamed product"));
  }
  function itemBrand(item) {
    const record = item && item.record || {};
    const product = adminProductRecord(record);
    return String(adminTextValue(product.brand, record.brand)).trim();
  }
  function isApproved(record) {
    return String(record.status || "").toLowerCase().indexOf("approved") >= 0;
  }
  function isRejected(record) {
    return String(record && record.status || "").toLowerCase().indexOf("rejected") === 0;
  }
  function removeFromLocalMarketIndex(record) {
    const product = record && (record.suggestedProduct || record);
    if (!product || !product.country || typeof marketProductStorageKey !== "function") return;
    try {
      const code = String(product.country || "").toUpperCase();
      const key = marketProductStorageKey(code);
      const stored = JSON.parse(localStorage.getItem(key) || "[]");
      if (!Array.isArray(stored)) return;
      const productKey = product.productKey || stableProductKey(code, product.brand || "", product.name || "");
      const barcode = String(product.barcode || record.barcode || "");
      const size = normalisePackageSizeKey(product.sizeLabel || product.size || "");
      const kept = stored.filter(function (item) {
        return !(String(item.productKey || "") === productKey &&
          String(item.barcode || "") === barcode &&
          normalisePackageSizeKey(item.sizeLabel || item.size || "") === size);
      });
      localStorage.setItem(key, JSON.stringify(kept));
    } catch (error) {
      alert("The rejection was saved, but FOSCH could not remove the matching local product-index entry.");
    }
  }
  function brandLogoRegistry() {
    try {
      const value = JSON.parse(localStorage.getItem(LOGO_KEY) || "{}");
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch (ignored) { return {}; }
  }
  function logoFor(brand) {
    const candidates = String(brand || "").split(/[,;|/]+/).map(function (value) {
      return value.trim();
    }).filter(Boolean);
    if (!candidates.length) return null;
    const registry = brandLogoRegistry();
    for (const candidate of candidates) {
      const key = normaliseBrandKey(candidate);
      if (!key) continue;
      const entry = registry[key];
      if (entry && String(entry.dataUrl || "").startsWith("data:image/")) return entry;
    }
    return null;
  }
  function isPublicProductMediaUrl(value){return typeof value==="string"&&/^https:\/\/mqgvagftvuybietazbdc\.supabase\.co\/storage\/v1\/object\/public\/fosch-public-product-media\//.test(value)}
  function recordPhotos(record){
    if(!record)return[];
    const product=adminProductRecord(record);
    const stored=Array.isArray(product.officialPhotos)?product.officialPhotos:[];
    const latest=String(product.officialPhoto||"");
    const ordered=latest?[latest].concat(stored.filter(v=>v!==latest)):stored;
    const seen=[];
    ordered.forEach(function(value){if(typeof value==="string"&&(value.startsWith("data:image/")||isPublicProductMediaUrl(value))&&seen.indexOf(value)<0&&seen.length<5)seen.push(value)});
    return seen;
  }
  function renderProductMedia(product) {
    if(!product)return"";
    const fullBrand=String(product.brand||product.brands||"").trim();
    const brands=Array.from(new Set([fullBrand].concat(fullBrand.split(/[,;|/]+/).map(v=>v.trim())).filter(Boolean)));
    for(const brand of brands){
      const logo=logoFor(brand);
      const publicUrl=window.FOSCHCloud&&window.FOSCHCloud.publicBrandLogoUrl?window.FOSCHCloud.publicBrandLogoUrl(brand):"";
      const src=String(product.brandLogoUrl||(logo&&logo.publicUrl)||(logo&&logo.dataUrl)||publicUrl||"");
      if(src){const label=String((logo&&logo.brand)||brand).trim();return "<div class=\"product-media-row\"><img class=\"product-brand-logo\" loading=\"lazy\" src=\""+esc(src)+"\" alt=\""+esc(label)+" brand logo\" onerror=\"this.style.display='none'\"></div>"}
    }
    return "";
  }
  function renderOfficialProductPhotos(product) {
    if (!product) return "";
    const photos = recordPhotos(product).slice(0, 5);
    if (!photos.length) return "";
    return "<section class=\"official-product-gallery\"><b>Official product images</b><div class=\"official-product-gallery-grid\">" +
      photos.map(function (photo, index) {
        return "<img class=\"product-official-photo\" loading=\"lazy\" decoding=\"async\" src=\"" + esc(photo) + "\" alt=\"Official product image " + (index + 1) + "\">";
      }).join("") + "</div></section>";
  }
  function renderAdminOfficialProductPhotos(item) {
    if (!item || !item.record) return "";
    const record=item.record;
    const product=adminProductRecord(record);
    const photos=recordPhotos(product);
    if (!photos.length) return "";
    const id=urlArg(item.id),kind=item.kind;
    return "<section class=\"official-product-gallery admin-official-gallery\"><b>Official product images · administrator controls</b><div class=\"official-product-gallery-grid\">"+
      photos.map(function(photo,index){
        return "<div class=\"admin-official-photo-item\"><img class=\"product-official-photo\" loading=\"lazy\" decoding=\"async\" src=\""+esc(photo)+"\" alt=\"Official product image "+(index+1)+"\">"+
          "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.deleteOfficialPhoto('"+kind+"',decodeURIComponent('"+id+"'),"+index+")\">Delete image</button></div>";
      }).join("")+"</div></section>";
  }
  function imagePreview(record) {
    const evidence = Array.isArray(record.photos) ? record.photos : [];
    const localPhotos = evidence.filter(function (value) {
      return typeof value === "string" && value.startsWith("data:image/");
    });
    if (typeof record.photo === "string" && record.photo.startsWith("data:image/")) localPhotos.push(record.photo);
    const signedPhotos = Array.isArray(record.evidencePhotoUrls) ? record.evidencePhotoUrls.filter(function (value) {
      return typeof value === "string" &&
        value.indexOf("https://mqgvagftvuybietazbdc.supabase.co/storage/v1/object/sign/fosch-submission-photos/") === 0;
    }) : [];
    const photos = [];
    signedPhotos.concat(localPhotos).forEach(function (value) {
      if (photos.indexOf(value) < 0 && photos.length < 5) photos.push(value);
    });
    if (!photos.length) return "";
    return "<section class=\"admin-evidence-gallery\"><b>Submitted label / evidence photos</b><div class=\"admin-evidence-gallery-list\">" +
      photos.map(function (photo, index) {
        return "<img class=\"admin-submission-image\" loading=\"lazy\" decoding=\"async\" src=\"" +
          esc(photo) + "\" alt=\"Submitted evidence photo " + (index + 1) + "\">";
      }).join("") + "</div></section>";
  }
  function submissionCard(item) {
    const record = item.record;
    const product = adminProductRecord(record);
    const title = itemLabel(item);
    const brand = itemBrand(item);
    const barcode = adminTextValue(product.barcode, record.barcode, record.product_barcode);
    const packageSize = adminTextValue(product.sizeLabel, product.size, record.sizeLabel, record.package_size);
    const marketCountry = adminTextValue(product.country, record.country, record.country_code);
    const origin = adminTextValue(product.producedIn, product.madeIn, product.origin,
      record.producedIn, record.madeIn, record.origin,
      Array.isArray(product.producedInCountries) ? product.producedInCountries.join(", ") : "");
    const productMetaMarkup =
      (packageSize ? "<span class=\"admin-submission-meta\"><b>Package size:</b> " + esc(packageSize) + "</span>" : "") +
      (marketCountry ? "<span class=\"admin-submission-meta\"><b>Market:</b> " + esc(allCountryLabel(marketCountry)) + "</span>" : "") +
      (origin ? "<span class=\"admin-submission-meta\"><b>Origin:</b> " + esc(origin) + "</span>" : "");
    const brandMediaMarkup = renderProductMedia(product);
    const rejected = isRejected(record);
    const status = !record._foschRemote
      ? "Local draft · not shared"
      : (rejected ? "Rejected" : (isApproved(record) ? "Approved" : "Pending review"));
    const id = urlArg(item.id);
    const type = item.kind;
    const officialPhotosMarkup = renderAdminOfficialProductPhotos(item);
    const brandCall = brand ? "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.captureBrandLogo(decodeURIComponent('" + urlArg(brand) + "'))\">Capture brand logo</button><button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.uploadBrandLogo(decodeURIComponent('" + urlArg(brand) + "'))\">Upload brand logo</button>" : "";
    const rejectionDetails = rejected
      ? "<div class=\"warning\"><b>Rejection reason:</b> " + esc(record.rejectionReason || "No reason supplied") +
        (record._foschRemote ? "<small>Stored with the shared submission record.</small>" :
        "<small>Retained on this device until " + esc(record.rejectionExpiresAt ? formatAdminDateTime(record.rejectionExpiresAt) : "seven-day expiry") + ".</small>") + "</div>"
      : "";
    const rejectButton = rejected || !record._foschRemote ? "" : "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.reject('" + type + "',decodeURIComponent('" + id + "'))\">Reject</button>";
    const localSyncMessage = !record._foschRemote ? "<div class=\"warning\"><b>Local draft — not yet in Supabase.</b><small>" + esc(record.cloudSyncError || (record.cloudSyncStatus === "syncing" ? "Upload in progress." : "This device copy will upload automatically when an internet connection is detected.")) + "</small></div>" : "";
    const approveButton = rejected || !record._foschRemote ? "" : "<button type=\"button\" class=\"primary\" onclick=\"FOSCHAdmin.approve('" + type + "',decodeURIComponent('" + id + "'))\">" + (isApproved(record) ? "Re-approve" : "Approve") + "</button>";
    // Official product media actions belong on both local drafts and shared
    // submissions. Previously these were accidentally hidden for every remote row.
    const localMediaButtons =
      "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.captureOfficialPhoto('" + type + "',decodeURIComponent('" + id + "'))\">Capture official photo</button>" +
      "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.uploadOfficialPhoto('" + type + "',decodeURIComponent('" + id + "'))\">Upload image from device</button>";
    return "<article class=\"admin-submission-card\" data-fosch-admin-open-kind=\"" + esc(type) + "\" data-fosch-admin-open-id=\"" + esc(item.id) + "\">" +
      "<div class=\"admin-submission-top\"><button type=\"button\" class=\"admin-submission-open\" onclick=\"FOSCHAdmin.edit('" + type + "',decodeURIComponent('" + id + "'))\" aria-label=\"Open submission: " + esc(title) + "\"><span class=\"admin-submission-title\">" + esc(title) + "</span>" +
      (brand ? "<span class=\"admin-submission-meta\">" + esc(brand) + "</span>" : "") +
      "<span class=\"admin-submission-meta\">" + esc(type === "product" ? "Product contribution" : "Correction report") + " · " +
      esc(barcode || "No barcode") + "</span>" + productMetaMarkup +
      "<span class=\"admin-submission-meta\">" + esc(record.date ? formatAdminDateTime(record.date) : "Date not recorded") + "</span></button>" +
      "<span class=\"admin-status " + (isApproved(record) ? "approved" : "") + "\">" + esc(status) + "</span></div>" +
      brandMediaMarkup + officialPhotosMarkup + imagePreview(record) + rejectionDetails + localSyncMessage + nutritionMarkup(record) +
      (product.cultures ? "<div class=\"admin-submission-meta\"><b>Cultures / microorganisms:</b> " + esc(product.cultures) + "</div>" : "") +
      (adminIngredientValue(product.ingredients, record.ingredients)
        ? "<div class=\"admin-submission-meta\"><b>Ingredients:</b> <span style=\"white-space:pre-wrap;overflow-wrap:anywhere\">" + esc(adminIngredientValue(product.ingredients, record.ingredients)) + "</span></div>"
        : (item.kind === "correction" && record.message
          ? "<div class=\"admin-submission-meta\"><b>Correction details:</b> " + esc(record.message) + "</div>"
          : "<div class=\"admin-submission-meta\"><b>Ingredients:</b> No ingredient details supplied</div>")) +
      "<div class=\"admin-action-grid\">" + approveButton +
      "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.edit('" + type + "',decodeURIComponent('" + id + "'))\">Edit submission</button>" +
      localMediaButtons + brandCall + rejectButton +
      "<button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.remove('" + type + "',decodeURIComponent('" + id + "'))\">Delete</button>" +
      "</div></article>";
  }

  function brandCardsMarkup() {
    const seen = Object.create(null);
    getItems().forEach(function (item) {
      const brand = itemBrand(item);
      const key = normaliseBrandKey(brand);
      if (key && !seen[key]) seen[key] = brand;
    });
    const brands = Object.keys(seen).map(function (key) { return { key: key, name: seen[key] }; });
    if (!brands.length) return "<p class=\"muted\">Brand names will appear here when product submissions are available.</p>";
    return brands.map(function (item) {
      const logo = logoFor(item.name);
      return "<article class=\"admin-brand-card\"><div class=\"admin-brand-row\">" +
        (logo ? "<img class=\"admin-brand-logo\" src=\"" + esc(logo.dataUrl) + "\" alt=\"" + esc(item.name) + " logo\">" : "<div class=\"admin-brand-logo\" aria-hidden=\"true\">＋</div>") +
        "<div class=\"admin-brand-name\">" + esc(item.name) + "<div class=\"admin-submission-meta\">" + (logo ? "Published for all users" : "No logo added") + "</div></div>" +
        "</div><div class=\"admin-action-grid\"><button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.captureBrandLogo(decodeURIComponent('" + urlArg(item.name) + "'))\">Capture " + (logo ? "replacement logo" : "logo") + "</button><button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.uploadBrandLogo(decodeURIComponent('" + urlArg(item.name) + "'))\">Upload from device</button></div></article>";
    }).join("");
  }
  function auditMarkup() {
    const entries = remoteAuditLog.concat(auditLog).sort(function (a, b) {
      return String(b.at || "").localeCompare(String(a.at || ""));
    });
    if (!entries.length) return "<section class=\"panel empty\"><h3>No admin activity yet</h3><p class=\"muted\">Sign-ins, approvals, edits and deletions will be recorded here.</p></section>";
    return entries.map(function (entry) {
      return "<article class=\"admin-audit-row\"><b>" + esc(entry.action) +
        (entry.recordLabel ? " · " + esc(entry.recordLabel) : "") + "</b>" +
        "<small>" + esc(entry.at ? formatAdminDateTime(entry.at) : "Unknown time") + " · " + esc(entry.actor || DEFAULT_EMAIL) + "</small>" +
        (entry.reason ? "<small>Reason: " + esc(entry.reason) + "</small>" : "") +
        (entry.details ? "<small>" + esc(entry.details) + "</small>" : "") +
        "</article>";
    }).join("");
  }

  function allItemCountry(item) {
    const product=item&&item.record&&(item.record.suggestedProduct||item.record);
    return String(product&&product.country||item&&item.record&&item.record.country||"").trim();
  }
  function allCountryLabel(value) {
    const raw=String(value||"").trim();
    if(/^[A-Za-z]{2}$/.test(raw)){
      try{return new Intl.DisplayNames(["en"],{type:"region"}).of(raw.toUpperCase())||raw.toUpperCase();}catch(ignored){}
    }
    return raw;
  }
  function allCountryOptions(items) {
    const values=Object.create(null);
    items.forEach(function(item){const value=allItemCountry(item);if(value)values[value.toUpperCase()]=value;});
    return Object.keys(values).sort().map(function(key){return values[key];});
  }
  function allBrandOptions(items) {
    const values=Object.create(null);
    items.forEach(function(item){const value=itemBrand(item);const key=normaliseBrandKey(value);if(key&&!values[key])values[key]=value;});
    return Object.keys(values).sort().map(function(key){return values[key];});
  }
  function allSearchSuggestionsMarkup(items) {
    const query=String(allFilterText||"").trim().toLowerCase();
    if(!query||(allFilterMode==="brand"&&selectedBrandFilter===allFilterText))return "";
    if(allFilterMode==="brand"){
      return allBrandOptions(items).filter(function(name){return name.toLowerCase().indexOf(query)>=0;}).slice(0,8).map(function(name){
        return "<button type=\"button\" class=\"admin-search-suggestion\" role=\"option\" onclick=\"FOSCHAdmin.selectAllBrand(decodeURIComponent('"+urlArg(name)+"'))\">"+esc(name)+"</button>";
      }).join("");
    }
    if(allFilterMode==="product"){
      const seen=Object.create(null),matches=[];
      items.forEach(function(item){
        const name=itemLabel(item),brand=itemBrand(item),key=(name+"|"+brand).toLowerCase();
        if(name.toLowerCase().indexOf(query)<0||seen[key])return;
        seen[key]=true;
        matches.push({name:name,brand:brand});
      });
      return matches.slice(0,8).map(function(match){
        return "<button type=\"button\" class=\"admin-search-suggestion\" role=\"option\" onclick=\"FOSCHAdmin.selectAllProduct(decodeURIComponent('"+urlArg(match.name)+"'))\"><b>"+esc(match.name)+"</b>"+(match.brand?"<small>"+esc(match.brand)+"</small>":"")+"</button>";
      }).join("");
    }
    return "";
  }
  function updateAllSearch(value) {
    const next=String(value||"");
    if(allFilterMode==="brand"&&next!==allFilterText)selectedBrandFilter="";
    allFilterText=next;
    const target=document.getElementById("adminAllSuggestions");
    if(target)target.innerHTML=allSearchSuggestionsMarkup(getAllItems());
  }
  function selectAllBrand(value) {
    selectedBrandFilter=String(value||"").trim();
    allFilterText=selectedBrandFilter;
    const input=document.getElementById("adminAllSearchText");
    const suggestions=document.getElementById("adminAllSuggestions");
    if(input)input.value=allFilterText;
    if(suggestions)suggestions.innerHTML="";
  }
  function selectAllProduct(value) {
    allFilterText=String(value||"").trim();
    const input=document.getElementById("adminAllSearchText");
    const suggestions=document.getElementById("adminAllSuggestions");
    if(input)input.value=allFilterText;
    if(suggestions)suggestions.innerHTML="";
  }
  function updateAllCountry(value) { allFilterCountry=String(value||""); }
  function setAllFilterMode(mode) {
    const allowed=["all","approved","brand","product","country"];
    allFilterMode=allowed.indexOf(mode)>=0?mode:"all";
    allFilterText="";selectedBrandFilter="";allFilterCountry="";allFilterApplied=false;
    updateDashboardPanels();
  }
  function searchAllSubmissions() {
    if(allFilterMode==="brand"&&!selectedBrandFilter){alert("Choose a brand from the suggestions before searching.");return;}
    if(allFilterMode==="product"&&!String(allFilterText||"").trim()){alert("Enter a product name or part of a product name to search.");return;}
    if(allFilterMode==="country"&&!allFilterCountry){alert("Choose a country before searching.");return;}
    allFilterApplied=true;
    updateDashboardPanels();
  }
  function clearAllSubmissionsSearch() {
    allFilterMode="all";allFilterText="";selectedBrandFilter="";allFilterCountry="";allFilterApplied=false;
    updateDashboardPanels();
  }
  function allSubmissionsMarkup(items) {
    const modeOptions=[["all","All"],["approved","Approved"],["brand","Brand Name"],["product","Product Name"],["country","Country"]];
    const filterOptions=modeOptions.map(function(option){return "<option value=\""+option[0]+"\" "+(allFilterMode===option[0]?"selected":"")+">"+option[1]+"</option>";}).join("");
    let searchInput="";
    if(allFilterMode==="brand"||allFilterMode==="product"){
      searchInput="<label for=\"adminAllSearchText\">"+(allFilterMode==="brand"?"Brand name":"Product name")+"</label>"+
        "<input id=\"adminAllSearchText\" class=\"field\" type=\"search\" autocomplete=\"off\" placeholder=\""+(allFilterMode==="brand"?"Start typing a brand":"Start typing a product name")+"\" value=\""+esc(allFilterText)+"\" oninput=\"FOSCHAdmin.updateAllSearch(this.value)\">"+
        "<div id=\"adminAllSuggestions\" class=\"admin-search-suggestions\" role=\"listbox\">"+allSearchSuggestionsMarkup(items)+"</div>"+
        (allFilterMode==="brand"?"<small class=\"muted\">Select a suggested brand before searching.</small>":"<small class=\"muted\">Partial product names are supported; suggestions appear as you type.</small>");
    } else if(allFilterMode==="country"){
      searchInput="<label for=\"adminAllCountry\">Country</label><select id=\"adminAllCountry\" class=\"field\" onchange=\"FOSCHAdmin.updateAllCountry(this.value)\"><option value=\"\">Select a country</option>"+
        allCountryOptions(items).map(function(value){return "<option value=\""+esc(value)+"\" "+(allFilterCountry.toUpperCase()===value.toUpperCase()?"selected":"")+">"+esc(allCountryLabel(value))+"</option>";}).join("")+"</select>";
    } else if(allFilterMode==="approved"){
      searchInput="<p class=\"muted admin-search-hint\">Only submissions marked Approved will be shown.</p>";
    } else {
      searchInput="<p class=\"muted admin-search-hint\">Browse every available submission, including pending and rejected records.</p>";
    }
    let shown=items;
    if(allFilterApplied){
      if(allFilterMode==="approved")shown=items.filter(function(item){return isApproved(item.record);});
      else if(allFilterMode==="brand")shown=items.filter(function(item){return normaliseBrandKey(itemBrand(item))===normaliseBrandKey(selectedBrandFilter);});
      else if(allFilterMode==="product"){
        const query=String(allFilterText||"").trim().toLowerCase();
        shown=items.filter(function(item){return itemLabel(item).toLowerCase().indexOf(query)>=0;});
      } else if(allFilterMode==="country")shown=items.filter(function(item){return allItemCountry(item).toUpperCase()===allFilterCountry.toUpperCase();});
    }
    const resultMarkup=shown.length?shown.map(submissionCard).join(""):"<section class=\"panel empty\"><h3>No matching submissions</h3><p class=\"muted\">Try another filter or clear the search.</p></section>";
    return "<section class=\"admin-all-search\"><label for=\"adminAllFilter\">Filter by</label><select id=\"adminAllFilter\" class=\"field\" onchange=\"FOSCHAdmin.setAllFilterMode(this.value)\">"+filterOptions+"</select>"+
      searchInput+"<div class=\"admin-all-search-actions\"><button type=\"button\" class=\"primary\" onclick=\"FOSCHAdmin.searchAllSubmissions()\">Search</button><button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.clearAllSubmissionsSearch()\">Clear</button></div></section>"+
      "<p class=\"muted admin-all-count\">Showing "+shown.length+" of "+items.length+" submissions.</p>"+resultMarkup;
  }
  function dashboardMarkup() {
    if (!authenticated) return "<section class=\"panel\"><p>Admin session expired. Please sign in again.</p></section>";
    const items = getItems();
    const allItems = getAllItems();
    const sharedItems = items.filter(function (item) { return !!item.record._foschRemote; });
    const localItems = items.filter(function (item) { return !item.record._foschRemote; });
    const submissions = sharedItems.length
      ? sharedItems.map(submissionCard).join("")
      : "<section class=\"panel empty\"><h3>No shared submissions awaiting review</h3><p class=\"muted\">Only submissions confirmed in Supabase appear in this queue.</p></section>";
    const localDrafts = localItems.length
      ? "<h2>Local drafts — not in Supabase</h2><p class=\"muted\">These records are stored on this device only until their upload succeeds. They cannot be approved or rejected as shared submissions.</p>" + localItems.map(submissionCard).join("")
      : "";
    const brandMarkup = "<h2>Brand logos</h2><p class=\"muted\">Administrators can capture a logo with the in-app camera or select an image from this device. Administrator brand logos are published through shared media storage and are visible to all users.</p>" + brandCardsMarkup();
    const submissionsContent = "<p class=\"muted\">" + sharedItems.length + " shared submission" + (sharedItems.length === 1 ? "" : "s") +
      " awaiting review · " + localItems.length + " local draft" + (localItems.length === 1 ? "" : "s") + " awaiting upload.</p>" +
      submissions + localDrafts + brandMarkup;
    const panels = "<div class=\"admin-dashboard-shell\">" +
      "<input class=\"admin-tab-radio\" type=\"radio\" name=\"foschAdminTab\" id=\"foschAdminTabSubmissions\" value=\"submissions\" " + (activeTab === "submissions" ? "checked" : "") + ">" +
      "<input class=\"admin-tab-radio\" type=\"radio\" name=\"foschAdminTab\" id=\"foschAdminTabAll\" value=\"all\" " + (activeTab === "all" ? "checked" : "") + ">" +
      "<input class=\"admin-tab-radio\" type=\"radio\" name=\"foschAdminTab\" id=\"foschAdminTabActivity\" value=\"activity\" " + (activeTab === "activity" ? "checked" : "") + ">" +
      "<div class=\"admin-tabs\" role=\"tablist\" aria-label=\"Administrator sections\">" +
      "<label role=\"tab\" for=\"foschAdminTabSubmissions\" aria-controls=\"adminPanelSubmissions\">Submissions</label>" +
      "<label role=\"tab\" for=\"foschAdminTabAll\" aria-controls=\"adminPanelAll\">All Submissions</label>" +
      "<label role=\"tab\" for=\"foschAdminTabActivity\" aria-controls=\"adminPanelActivity\">Activity log (" + (remoteAuditLog.length + auditLog.length) + ")</label></div>" +
      "<div class=\"admin-tab-panels\">" +
      "<section id=\"adminPanelSubmissions\" class=\"admin-tab-panel admin-panel-submissions\">" + submissionsContent + "</section>" +
      "<section id=\"adminPanelAll\" class=\"admin-tab-panel admin-panel-all\">" + allSubmissionsMarkup(allItems) + "</section>" +
      "<section id=\"adminPanelActivity\" class=\"admin-tab-panel admin-panel-activity\">" + auditMarkup() + "</section>" +
      "</div></div>";
    return "<div class=\"admin-head\"><div><h1>Admin dashboard</h1><div class=\"admin-submission-meta\">Signed in as " + esc(DEFAULT_EMAIL) + "</div></div><div class=\"admin-head-actions\"><button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.refreshDashboard()\">Refresh</button><button type=\"button\" class=\"secondary\" onclick=\"FOSCHAdmin.logout()\">Sign out</button></div></div>" +
      panels +
      "<div class=\"warning\">Shared product submissions and moderation actions are stored in Supabase. Unsent drafts remain on this device until a network connection is available. Product evidence remains private; official product images and brand logos use a separate public-read bucket.</div>";
  }

  // Replace dashboard panel contents without replacing the app or its tab controls.
  function updateDashboardPanels() {
    const app = document.getElementById("app");
    if (!app || !app.querySelector(".admin-dashboard-shell")) return false;
    const scratch = document.createElement("div");
    scratch.innerHTML = dashboardMarkup();
    const fresh = scratch.querySelector(".admin-dashboard-shell");
    if (!fresh) return false;
    ["adminPanelSubmissions", "adminPanelAll", "adminPanelActivity"].forEach(function (id) {
      const current = app.querySelector("#" + id);
      const next = fresh.querySelector("#" + id);
      if (current && next) current.innerHTML = next.innerHTML;
    });
    const currentActivityTab = app.querySelector('label[for="foschAdminTabActivity"]');
    const nextActivityTab = fresh.querySelector('label[for="foschAdminTabActivity"]');
    if (currentActivityTab && nextActivityTab) currentActivityTab.textContent = nextActivityTab.textContent;
    return true;
  }

  function editMarkup() {
    if (!authenticated || !editingRef) return "<section class=\"panel\"><p>No submission is selected.</p><button class=\"secondary\" onclick=\"FOSCHAdmin.backToDashboard()\">Back</button></section>";
    const item = findItem(editingRef.kind, editingRef.id);
    if (!item) return "<section class=\"panel\"><p>This submission no longer exists.</p><button class=\"secondary\" onclick=\"FOSCHAdmin.backToDashboard()\">Back</button></section>";
    const record = item.record;
    const structured = item.kind === "product" || !!record.suggestedProduct || !!record.suggested_product || !!record.product;
    const product = structured ? adminProductRecord(record) : record;
    const fields = structured
      ? "<label for=\"adminEditBrand\">Brand</label><input id=\"adminEditBrand\" class=\"field\" value=\"" + esc(product.brand || "") + "\">" +
        "<label for=\"adminEditName\">Product name</label><input id=\"adminEditName\" class=\"field\" value=\"" + esc(product.name || "") + "\" required>" +
        "<label for=\"adminEditBarcode\">Barcode</label><input id=\"adminEditBarcode\" class=\"field\" value=\"" + esc(product.barcode || record.barcode || "") + "\">" +
        "<label for=\"adminEditSize\">Package size</label><input id=\"adminEditSize\" class=\"field\" value=\"" + esc(product.sizeLabel || product.size || "") + "\">" +
        "<label for=\"adminEditIngredients\">Ingredients</label><textarea id=\"adminEditIngredients\" class=\"field\" rows=\"5\">" + esc(product.ingredients || "") + "</textarea><small>Replace the complete ingredient list with the full wording from the label.</small>" +
        "<label for=\"adminEditCultures\">Cultures / microorganisms</label><textarea id=\"adminEditCultures\" class=\"field\" rows=\"2\">" + esc(product.cultures || "") + "</textarea>" +
        "<label for=\"adminEditOrigin\">Produced in / Made in</label><input id=\"adminEditOrigin\" class=\"field\" value=\"" + esc(product.producedIn || "") + "\">" +
        "<label for=\"adminEditOriginPercentage\">Country-of-origin percentage</label><input id=\"adminEditOriginPercentage\" class=\"field\" value=\"" + esc(product.producedInPercentage == null ? "" : product.producedInPercentage) + "\">" +
        nutritionEditorMarkup(product)
      : "<label for=\"adminEditTarget\">Correction target</label><input id=\"adminEditTarget\" class=\"field\" value=\"" + esc(record.target || "") + "\">" +
        "<label for=\"adminEditMessage\">Correction details</label><textarea id=\"adminEditMessage\" class=\"field\" rows=\"5\">" + esc(record.message || "") + "</textarea>" +
        "<label for=\"adminEditSource\">Source</label><input id=\"adminEditSource\" class=\"field\" value=\"" + esc(record.source || "") + "\">";
    return "<button class=\"back\" type=\"button\" onclick=\"FOSCHAdmin.backToDashboard()\">‹ Admin dashboard</button><h1>Edit submission</h1><p class=\"muted\">" + esc(itemLabel(item)) + "</p>" +
      "<section class=\"panel\"><form class=\"admin-edit-form\" onsubmit=\"FOSCHAdmin.saveEdit(event)\">" + fields +
      "<label for=\"adminEditReason\">Reason for editing (required)</label><textarea id=\"adminEditReason\" class=\"field\" rows=\"3\" minlength=\"10\" required placeholder=\"Explain why these changes are needed\"></textarea>" +
      "<p class=\"admin-reason-note\">A reason of at least 10 characters is required and will be saved in the local audit log.</p>" +
      "<button class=\"primary\" type=\"submit\" style=\"width:100%;margin-top:14px\">Save changes</button><button type=\"button\" class=\"secondary\" style=\"width:100%;margin-top:8px\" onclick=\"FOSCHAdmin.backToDashboard()\">Cancel</button></form></section>";
  }
  function validReason(reason) {
    const value = String(reason || "").trim();
    return value.length >= 10 && /[a-z0-9]/i.test(value);
  }
  function askReason(action) {
    const reason = prompt("Enter the reason for " + action + " (at least 10 characters).");
    if (reason === null) return null;
    if (!validReason(reason)) {
      alert("Please provide a meaningful reason of at least 10 characters.");
      return null;
    }
    return reason.trim();
  }
  async function signIn(event) {
    if (event && event.preventDefault) event.preventDefault();
    const email = String((document.getElementById("adminEmail") || {}).value || "").trim().toLowerCase();
    const password = String((document.getElementById("adminPass") || {}).value || "");
    const status = document.getElementById("adminLoginStatus");
    if (!window.FOSCHCloud) {
      if (status) status.textContent = "The authentication service is unavailable. Reload FOSCH and try again.";
      return;
    }
    if (status) status.textContent = "Signing in securely…";
    try {
      const user = await window.FOSCHCloud.signIn(email, password);
      authenticated = true;
      DEFAULT_EMAIL = String((user && user.email) || email || "Administrator");
      activeTab = "submissions";
      await refreshRemoteData();
      writeAudit("Admin sign-in", "", "", "", "", "Authenticated through Supabase Auth.");
      page = "adminDashboard";
      pageHistory = [];
      suppressNextHistoryPush = true;
      render();
      startAdminPolling();
    } catch (error) {
      authenticated = false;
      if (status) status.textContent = String(error && error.message || "Sign-in failed. Check the email and password.");
    }
  }
  function setTab(tab) {
    if (!requireAdmin()) return;
    activeTab = tab === "activity" ? "activity" : (tab === "all" ? "all" : "submissions");
    const radio = document.getElementById(activeTab === "activity" ? "foschAdminTabActivity" : (activeTab === "all" ? "foschAdminTabAll" : "foschAdminTabSubmissions"));
    if (radio) radio.checked = true;
  }

  // Native radio/label selection changes the visible tab panel through CSS.
  // This listener only synchronizes state for later refreshes and rerenders.
  document.addEventListener("change", function (event) {
    const radio = event.target;
    if (!radio || !radio.matches || !radio.matches(".admin-dashboard-shell > .admin-tab-radio")) return;
    setTab(radio.value);
  }, true);

  // Tapping the body of an All Submissions card opens it. Dedicated action
  // controls and disclosure summaries keep their individual behaviour.
  document.addEventListener("click", function (event) {
    const target = event.target;
    const card = target && target.closest ? target.closest(".admin-submission-card[data-fosch-admin-open-kind]") : null;
    if (!card) return;
    const isOpenHeader = target.closest(".admin-submission-open");
    const otherControl = target.closest("button:not(.admin-submission-open),a,input,textarea,select,summary,[role='button']");
    if (!isOpenHeader && otherControl) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    edit(card.getAttribute("data-fosch-admin-open-kind"), card.getAttribute("data-fosch-admin-open-id"));
  }, true);

  function recordRemoteAdminAudit(action,item,reason){
    const at=new Date().toISOString();
    remoteAuditLog.unshift({id:"optimistic-"+at,at:at,actor:DEFAULT_EMAIL,action:action,recordLabel:item&&item.record?String(item.record.client_record_id||item.id||""):"",reason:String(reason||""),details:""});
    remoteAuditLog=remoteAuditLog.slice(0,500);
  }
  function applyRemoteReviewResult(item,status,reason){
    const record=item.record,at=new Date().toISOString();
    record.status=status==="approved"?"approved-cloud":"rejected-cloud";
    record.reviewedAt=at;
    record.rejectionReason=status==="rejected"?String(reason||""):"";
    record.adminNote=status==="approved"?String(reason||""):"";
    recordRemoteAdminAudit(status==="approved"?"Submission approved":"Submission rejected",item,reason);
    if(status==="approved"&&typeof window.FOSCHApplyCloudApproval==="function"){
      try{window.FOSCHApplyCloudApproval(record)}catch(error){console.warn("FOSCH could not update the local approved product index:",error)}
    }
    updateDashboardPanels();
  }
  function approve(kind, id) {
    if (!requireAdmin()) return;
    const item = findItem(kind, id);
    if (!item) { alert("This submission could not be found."); return; }
    if (!item.record._foschRemote) {
      alert("This is a local device draft, not a shared Supabase submission. It will upload automatically when an internet connection is detected; review it after it appears in the shared queue.");
      return;
    }
    if (isRejected(item.record)) { alert("Rejected submissions cannot be approved."); return; }
    const note = prompt("Reason or review note for this approval (at least 10 characters):", "Approved after review");
    if (note === null) return;
    if (item.record._foschRemote) {
      if (!validReason(note)) { alert("Please provide a meaningful review reason of at least 10 characters."); return; }
      window.FOSCHCloud.adminUpdateSubmission(item.record._remoteId, {
        status: "approved", admin_note: String(note).trim(), rejection_reason: "",
        audit_action: "submission_approved"
      }, String(note).trim()).then(async function () {
        let cleanupError = null;
        try {
          if (!window.FOSCHCloud.cleanupApprovedSubmissionPhotos) throw new Error("The private photo cleanup function is not available in this build.");
          await window.FOSCHCloud.cleanupApprovedSubmissionPhotos(item.record._remoteId);
        } catch (error) {
          cleanupError = String(error && error.message || error);
        }
        applyRemoteReviewResult(item,"approved",String(note).trim());
        if (cleanupError) alert("The submission was approved, but its private evidence photos could not yet be deleted. " + cleanupError);
      }).catch(function (error) { alert("The shared submission could not be approved: " + String(error.message || error)); });
      return;
    }
    item.record.status = "approved-local";
    item.record.adminReviewedAt = new Date().toISOString();
    item.record.adminReviewedBy = DEFAULT_EMAIL;
    if (!persistRecords()) return;
    if (kind === "product") {
      saveMarketBrand(item.record.brand || "", item.record.country || marketCountry);
      saveMarketProduct(item.record);
    } else if (item.record.suggestedProduct) {
      const product = item.record.suggestedProduct;
      saveMarketBrand(product.brand || "", product.country || item.record.country || marketCountry);
      saveMarketProduct(Object.assign({}, product, { country: product.country || item.record.country || marketCountry }));
    }
    writeAudit("Submission approved", kind, id, itemLabel(item), String(note || "").trim(), "Marked approved on this device only.");
    updateDashboardPanels();
  }
  function reject(kind, id) {
    if (!requireAdmin()) return;
    const item = findItem(kind, id);
    if (!item) { alert("This submission could not be found."); return; }
    if (!item.record._foschRemote) {
      alert("This is a local device draft, not a shared Supabase submission. It will upload automatically when an internet connection is detected; review it after it appears in the shared queue.");
      return;
    }
    if (isRejected(item.record)) { alert("This submission has already been rejected."); return; }
    const reason = askReason("rejecting this submission");
    if (reason === null) return;
    if (item.record._foschRemote) {
      window.FOSCHCloud.adminUpdateSubmission(item.record._remoteId, {
        status: "rejected", rejection_reason: reason, audit_action: "submission_rejected"
      }, reason).then(function () {
        applyRemoteReviewResult(item,"rejected",reason);
      }).catch(function (error) { alert("The shared submission could not be rejected: " + String(error.message || error)); });
      return;
    }
    const previous = JSON.parse(JSON.stringify(item.record));
    const wasApproved = isApproved(item.record);
    const rejectedAt = new Date();
    const expiresAt = new Date(rejectedAt.getTime() + 7 * 24 * 60 * 60 * 1000);
    item.record.status = "rejected-local";
    item.record.rejectionReason = reason;
    item.record.rejectedAt = rejectedAt.toISOString();
    item.record.rejectionExpiresAt = expiresAt.toISOString();
    item.record.rejectedBy = DEFAULT_EMAIL;
    item.record.rejectionNotification = { title: "Submission rejected", message: reason, createdAt: rejectedAt.toISOString() };
    if (!persistRecords()) {
      item.records[item.index] = previous;
      return;
    }
    if (kind === "product" && wasApproved) removeFromLocalMarketIndex(item.record);
    writeAudit("Submission rejected", kind, id, itemLabel(item), reason,
      "Marked read-only on this device until " + expiresAt.toISOString() + ".");
    updateDashboardPanels();
  }
  function remove(kind, id) {
    if (!requireAdmin()) return;
    const item = findItem(kind, id);
    if (!item) { alert("This submission could not be found."); return; }
    const reason = askReason("deleting this submission");
    if (reason === null) return;
    if (!confirm(item.record._foschRemote
      ? "Remove this shared submission from the pending queue? It will be marked Rejected for the submitter, and the reason will be retained in the audit log."
      : "Delete \"" + itemLabel(item) + "\" from this device? This cannot be undone.")) return;
    if (item.record._foschRemote) {
      window.FOSCHCloud.adminDeleteSubmission(item.record._remoteId, reason).then(function () {
        item.record.status="rejected-cloud";item.record.reviewedAt=new Date().toISOString();item.record.rejectionReason=reason;
        recordRemoteAdminAudit("Submission deleted",item,reason);updateDashboardPanels();
      }).catch(function (error) { alert("The shared submission could not be deleted: " + String(error.message || error)); });
      return;
    }
    item.records.splice(item.index, 1);
    if (!persistRecords()) return;
    writeAudit("Submission deleted", kind, id, itemLabel(item), reason, "Removed from this device's local submission list.");
    updateDashboardPanels();
  }

  async function edit(kind, id) {
    if (!requireAdmin()) return;
    let item = findItem(kind, id);
    if (!item) {
      try { await refreshRemoteData(); } catch (error) { console.warn("FOSCH refreshed the admin list after a missed selection:", error); }
      item = findItem(kind, id);
    }
    if (!item) { alert("This submission could not be found. Refresh the administrator page and try again."); return; }
    editingRef = { kind: kind, id: String(item.id) };
    page = "adminEditSubmission";
    render();
  }
  function backToDashboard() {
    if (!requireAdmin()) return;
    editingRef = null;
    page = "adminDashboard";
    render();
  }
  function saveEdit(event) {
    if (event && event.preventDefault) event.preventDefault();
    if (!requireAdmin() || !editingRef) return;
    const item = findItem(editingRef.kind, editingRef.id);
    if (!item) { alert("This submission could not be found."); backToDashboard(); return; }
    const reason = String((document.getElementById("adminEditReason") || {}).value || "").trim();
    if (!validReason(reason)) { alert("Please provide a meaningful reason of at least 10 characters."); return; }
    const record = item.record;
    const structured = item.kind === "product" || !!record.suggestedProduct || !!record.suggested_product || !!record.product;
    if (structured) {
      const product = record.suggestedProduct || record.suggested_product || record.product || record;
      product.brand = String((document.getElementById("adminEditBrand") || {}).value || "").trim();
      product.name = String((document.getElementById("adminEditName") || {}).value || "").trim();
      product.barcode = String((document.getElementById("adminEditBarcode") || {}).value || "").trim();
      product.sizeLabel = String((document.getElementById("adminEditSize") || {}).value || "").trim();
      product.packageCount = typeof window.FOSCHParsePackageCount === "function" ? window.FOSCHParsePackageCount(product.sizeLabel) : null;
      product.ingredients = String((document.getElementById("adminEditIngredients") || {}).value || "").trim();
      product.cultures = String((document.getElementById("adminEditCultures") || {}).value || "").trim();
      product.producedIn = String((document.getElementById("adminEditOrigin") || {}).value || "").trim();
      product.producedInCountries = typeof window.FOSCHParseProducedInCountries === "function" ? window.FOSCHParseProducedInCountries(product.producedIn) : [];
      product.producedInPercentage = String((document.getElementById("adminEditOriginPercentage") || {}).value || "").trim();
      product.nutritionInfo = readAdminNutritionFromForm();
      if (item.kind === "correction") record.suggestedProduct = product;
      Object.assign(record, { brand: product.brand, name: product.name, barcode: product.barcode, sizeLabel: product.sizeLabel, packageCount: product.packageCount, ingredients: product.ingredients, cultures: product.cultures });
      if (item.kind !== "correction") {
        record.producedIn = product.producedIn;
        record.producedInCountries = product.producedInCountries;
        record.packageCount = product.packageCount;
        record.producedInPercentage = product.producedInPercentage;
        record.nutritionInfo = product.nutritionInfo;
      }
    } else {
      record.target = String((document.getElementById("adminEditTarget") || {}).value || "").trim();
      record.message = String((document.getElementById("adminEditMessage") || {}).value || "").trim();
      record.source = String((document.getElementById("adminEditSource") || {}).value || "").trim();
    }
    record.adminEditedAt = new Date().toISOString();
    record.adminEditedBy = DEFAULT_EMAIL;
    if (record._foschRemote) {
      const payload = Object.assign({}, record._remotePayload || {});
      const changes = {};
      if (structured) {
        const product = record.suggestedProduct || record;
        Object.assign(changes, {
          brand: product.brand, product_name: product.name, barcode: product.barcode,
          package_size: product.sizeLabel, ingredients: product.ingredients
        });
        const productChanges = {
          brand: product.brand, name: product.name, barcode: product.barcode,
          sizeLabel: product.sizeLabel, packageCount: product.packageCount, ingredients: product.ingredients,
          cultures: product.cultures, producedIn: product.producedIn,
          producedInCountries: product.producedInCountries, producedInPercentage: product.producedInPercentage,
          nutritionInfo: product.nutritionInfo
        };
        if (item.kind === "correction" && payload.suggestedProduct && typeof payload.suggestedProduct === "object") {
          payload.suggestedProduct = Object.assign({}, payload.suggestedProduct, productChanges);
        } else if (item.kind === "correction" && payload.suggested_product && typeof payload.suggested_product === "object") {
          payload.suggested_product = Object.assign({}, payload.suggested_product, productChanges);
        } else if (item.kind === "correction" && payload.product && typeof payload.product === "object") {
          payload.product = Object.assign({}, payload.product, productChanges);
        } else {
          Object.assign(payload, productChanges);
        }
      } else {
        Object.assign(changes, { target: record.target, message: record.message, source: record.source });
        Object.assign(payload, { target: record.target, message: record.message, source: record.source });
      }
      changes.payload = payload;
      changes.audit_action = "submission_edited";
      window.FOSCHCloud.adminUpdateSubmission(record._remoteId, changes, reason).then(function () {
        record._remotePayload=payload;
        recordRemoteAdminAudit("Submission edited",item,reason);
        editingRef = null; page = "adminDashboard"; render();
      }).catch(function (error) {
        alert("The shared submission could not be saved: " + String(error.message || error));
      });
      return;
    }
    if (!persistRecords()) return;
    if (item.kind === "product" && isApproved(record)) saveMarketProduct(record);
    if (item.kind === "correction" && isApproved(record) && record.suggestedProduct) saveMarketProduct(Object.assign({}, record.suggestedProduct, { country: record.suggestedProduct.country || record.country || marketCountry }));
    writeAudit("Submission edited", item.kind, item.id, itemLabel(item), reason, "Edited fields were saved locally.");
    editingRef = null;
    page = "adminDashboard";
    render();
  }

  async function deleteOfficialPhoto(kind,id,index) {
    if (!requireAdmin()) return;
    const item=findItem(kind,id);
    if (!item) { alert("This submission could not be found."); return; }
    const record=item.record;
    const isCorrection=kind==="correction"&&!!record.suggestedProduct;
    const product=isCorrection?record.suggestedProduct:record;
    const photos=recordPhotos(product);
    const photo=photos[Number(index)];
    if (!photo) { alert("This official image is no longer available. Refresh the administrator dashboard and try again."); return; }
    if (!confirm("Permanently delete official product image "+(Number(index)+1)+"? This cannot be undone.")) return;
    const nextPhotos=photos.filter(function(value,photoIndex){return photoIndex!==Number(index)});
    const nextProduct=Object.assign({},product,{officialPhotos:nextPhotos,officialPhoto:nextPhotos[0]||""});
    if (record._foschRemote) {
      if (!window.FOSCHCloud || !window.FOSCHCloud.adminUpdateSubmission) { alert("The administrator connection is unavailable."); return; }
      const remotePayload=Object.assign({},record._remotePayload||{});
      if (isCorrection&&remotePayload.suggestedProduct) remotePayload.suggestedProduct=Object.assign({},remotePayload.suggestedProduct,nextProduct);
      else Object.assign(remotePayload,nextProduct);
      try {
        await window.FOSCHCloud.adminUpdateSubmission(record._remoteId,{
          payload:remotePayload,
          audit_action:"official_product_photo_deleted",
          audit_details:{image_index:Number(index),storage_object:isPublicProductMediaUrl(photo)}
        },"Administrator removed an official product image.");
      } catch(error) {
        alert("The official image could not be removed from the product record: "+String(error&&error.message||error));
        return;
      }
      record._remotePayload=remotePayload;
      if(isCorrection)record.suggestedProduct=nextProduct;
      else Object.assign(record,nextProduct);
      let cleanupError=null;
      if(isPublicProductMediaUrl(photo)){
        try {
          if(!window.FOSCHCloud.deleteProductPhoto)throw new Error("The storage deletion function is unavailable in this build.");
          await window.FOSCHCloud.deleteProductPhoto(photo);
        } catch(error) { cleanupError=error; }
      }
      if(isApproved(record)&&typeof window.FOSCHApplyCloudApproval==="function"){
        try {
          const cacheRecord=Object.assign({},remotePayload,{status:"approved-cloud",country:product.country||record.country||marketCountry,barcode:product.barcode||record.barcode||""});
          window.FOSCHApplyCloudApproval(cacheRecord);
        } catch(cacheError) { console.warn("FOSCH could not refresh the approved product media cache:",cacheError); }
      }
      recordRemoteAdminAudit("Official product image deleted",item,"Administrator removed an official product image.");
      updateDashboardPanels();
      alert(cleanupError
        ?"The image was removed from the product record, but its stored file could not be deleted. "+String(cleanupError.message||cleanupError)
        :"Official product image deleted.");
      return;
    }
    if(isCorrection)record.suggestedProduct=nextProduct;
    else Object.assign(record,nextProduct);
    if(!persistRecords())return;
    if(kind==="product"&&isApproved(record))saveMarketProduct(record);
    if(isCorrection&&isApproved(record))saveMarketProduct(Object.assign({},nextProduct,{country:nextProduct.country||record.country||marketCountry}));
    writeAudit("Official product image deleted",kind,item.id,itemLabel(item),"","Removed an official product image"+(isPublicProductMediaUrl(photo)?" from public media storage.":" from the local record."));
    updateDashboardPanels();
    alert("Official product image deleted.");
  }

  function captureOfficialPhoto(kind, id) {
    if (!requireAdmin()) return;
    if (!findItem(kind, id)) { alert("This submission could not be found."); return; }
    const note = prompt("Optional note for adding an official product photo:", "Official product image captured by an administrator.");
    if (note === null) return;
    pendingMedia = { type: "productPhoto", kind: kind, id: String(id), note: String(note || "").trim(), source: "camera" };
    if (window.FOSCHBridge && window.FOSCHBridge.captureProductPhoto) window.FOSCHBridge.captureProductPhoto();
    else { pendingMedia = null; alert("The in-app camera is not available in this build."); }
  }
  function uploadOfficialPhoto(kind, id) {
    if (!requireAdmin()) return;
    if (!findItem(kind, id)) { alert("This submission could not be found."); return; }
    const note = prompt("Optional note for uploading an official product photo:", "Official product image supplied by an administrator.");
    if (note === null) return;
    pendingMedia = { type: "productPhoto", kind: kind, id: String(id), note: String(note || "").trim(), source: "device" };
    if (window.FOSCHBridge && window.FOSCHBridge.chooseAdminImage) window.FOSCHBridge.chooseAdminImage();
    else { pendingMedia = null; alert("Device image selection is not available in this build."); }
  }
  function captureBrandLogo(brand) {
    if (!requireAdmin()) return;
    const name = String(brand || "").trim();
    if (!name) return;
    const note = prompt("Optional note for adding or replacing this brand logo:", "Official brand logo captured by an administrator.");
    if (note === null) return;
    pendingMedia = { type: "brandLogo", brand: name, note: String(note || "").trim(), source: "camera" };
    if (window.FOSCHBridge && window.FOSCHBridge.captureProductPhoto) window.FOSCHBridge.captureProductPhoto();
    else { pendingMedia = null; alert("The in-app camera is not available in this build."); }
  }
  function uploadBrandLogo(brand) {
    if (!requireAdmin()) return;
    const name = String(brand || "").trim();
    if (!name) return;
    const note = prompt("Optional note for adding or replacing this brand logo:", "Official brand logo supplied by an administrator.");
    if (note === null) return;
    pendingMedia = { type: "brandLogo", brand: name, note: String(note || "").trim(), source: "device" };
    if (window.FOSCHBridge && window.FOSCHBridge.chooseAdminImage) window.FOSCHBridge.chooseAdminImage();
    else { pendingMedia = null; alert("Device image selection is not available in this build."); }
  }
  function isCapturingMedia() { return !!pendingMedia; }
  function onPhotoCaptured(dataUrl) {
    if (!pendingMedia) return false;
    const target = pendingMedia;
    pendingMedia = null;
    if (!String(dataUrl || "").startsWith("data:image/")) {
      alert("The camera did not return a valid image.");
      return true;
    }
    if (target.type === "productPhoto") {
      const item = findItem(target.kind, target.id);
      if (!item) { alert("The submission no longer exists."); return true; }
      const record = item.record;
      const product = target.kind === "correction" && record.suggestedProduct ? record.suggestedProduct : record;
      const latestPhoto = String(dataUrl);
      const previousPhotos = Array.isArray(product.officialPhotos) ? product.officialPhotos : [];
      const nextPhotos = [latestPhoto].concat(previousPhotos.filter(function (photo) {
        return typeof photo === "string" && (photo.startsWith("data:image/") || isPublicProductMediaUrl(photo)) && photo !== latestPhoto;
      })).slice(0, 5);
      const previousOfficialPhoto = product.officialPhoto;
      const previousOfficialPhotos = product.officialPhotos;
      product.officialPhotos = nextPhotos;
      product.officialPhoto = latestPhoto;
      if (target.kind === "correction" && record.suggestedProduct) record.suggestedProduct = product;

      if(record._foschRemote){
        (async function(){
          try{
            const country=product.country||record.country||marketCountry,barcode=product.barcode||record.barcode||"",published=[];
            for(const photo of nextPhotos){const url=photo.startsWith("data:image/")?await window.FOSCHCloud.uploadProductPhoto(photo,country,barcode):photo;if(url&&!published.includes(url)&&published.length<5)published.push(url)}
            const remotePayload=Object.assign({},record._remotePayload||{});
            const remoteProduct=target.kind==="correction"&&remotePayload.suggestedProduct?Object.assign({},remotePayload.suggestedProduct):remotePayload;
            remoteProduct.officialPhoto=published[0]||"";remoteProduct.officialPhotos=published;
            if(target.kind==="correction"&&remotePayload.suggestedProduct)remotePayload.suggestedProduct=remoteProduct;
            else{remotePayload.officialPhoto=published[0]||"";remotePayload.officialPhotos=published}
            const reason=String(target.note||"Administrator added an official product image after review.");
            await window.FOSCHCloud.adminUpdateSubmission(record._remoteId,{payload:remotePayload,audit_action:"official_product_photo_added",audit_details:{source:target.source==="device"?"device_upload":"camera_capture",public_media:true}},reason);
            if(isApproved(record)&&typeof window.FOSCHApplyCloudApproval==="function"){
              const cacheRecord=Object.assign({},remotePayload,{status:"approved-cloud",country:country,barcode:barcode});
              try{window.FOSCHApplyCloudApproval(cacheRecord)}catch(cacheError){console.warn("FOSCH local media cache failed:",cacheError)}
            }
            if(target.kind==="correction"&&record.suggestedProduct){record.suggestedProduct=Object.assign({},record.suggestedProduct,{officialPhoto:published[0]||"",officialPhotos:published});}
            else Object.assign(record,{officialPhoto:published[0]||"",officialPhotos:published});
            record._remotePayload=remotePayload;recordRemoteAdminAudit("Official product image published",item,reason);
            updateDashboardPanels();alert("Official product image published for FOSCH users.");
          }catch(error){
            product.officialPhoto=previousOfficialPhoto||"";product.officialPhotos=previousOfficialPhotos||[];
            if(target.kind==="correction"&&record.suggestedProduct)record.suggestedProduct=product;
            alert("The image could not be published. Check that the latest Supabase public-media SQL migration has been run. "+String(error&&error.message||error));
            updateDashboardPanels();
          }
        })();
        return true;
      }

      if (!persistRecords()) return true;
      if (target.kind === "product" && isApproved(record)) saveMarketProduct(record);
      if (target.kind === "correction" && isApproved(record) && record.suggestedProduct) saveMarketProduct(Object.assign({}, product, { country: product.country || record.country || marketCountry }));
      writeAudit("Official product photo added", target.kind, target.id, itemLabel(item), target.note, (target.source === "device" ? "Selected from device storage" : "Captured with FOSCH's in-app camera") + " and stored locally.");
    } else if (target.type === "brandLogo") {
      (async function(){
        try{
          const objectPath=window.FOSCHCloud.brandLogoPath(target.brand);
          const publicUrl=await window.FOSCHCloud.uploadPublicMedia(objectPath,String(dataUrl));
          await window.FOSCHCloud.registerBrandLogo(target.brand,objectPath);
          const registry=brandLogoRegistry();
          registry[normaliseBrandKey(target.brand)]={brand:target.brand,dataUrl:String(dataUrl),publicUrl:publicUrl,updatedAt:new Date().toISOString()};
          localStorage.setItem(LOGO_KEY,JSON.stringify(registry));
          writeAudit("Brand logo published","brand",normaliseBrandKey(target.brand),target.brand,target.note,(target.source==="device"?"Selected from device storage":"Captured with FOSCH's in-app camera")+" and published for all users.");
          updateDashboardPanels();
        }catch(error){
          alert("The brand logo could not be published. Check that the latest FOSCH R2 media SQL migration has been run and the media function is deployed. "+String(error&&error.message||error));
          updateDashboardPanels();
        }
      })();
    }
    updateDashboardPanels();
    return true;
  }
  function onPhotoFailed() {
    if (!pendingMedia) return false;
    pendingMedia = null;
    alert("No admin image was saved. You can try again.");
    if (authenticated) updateDashboardPanels();
    return true;
  }
  async function logout(returnHome) {
    if (!authenticated) return;
    writeAudit("Admin sign-out", "", "", "", "", "Administrator session ended.");
    authenticated = false;
    stopAdminPolling();
    lastRemoteSnapshotSignature = "";
    editingRef = null;
    pendingMedia = null;
    try { await window.FOSCHCloud.signOut(); } catch (error) { console.warn("FOSCH sign-out warning:", error); }
    remoteAuditLog = [];
    contributions = contributions.filter(function (record) { return !record._foschRemote; });
    correctionReports = correctionReports.filter(function (record) { return !record._foschRemote; });
    page = returnHome === true ? "home" : "adminLogin";
    pageHistory = [];
    selected = null;
    suppressNextHistoryPush = true;
    render();
    if (window.FOSCHBridge && typeof window.FOSCHBridge.showToast === "function") {
      window.FOSCHBridge.showToast("You have logged out");
    }
  }

  window.FOSCHAdmin = {
    isAuthenticated: function () { return authenticated && !!window.FOSCHCloud && window.FOSCHCloud.isAdmin(); },
    isCapturingMedia: isCapturingMedia,
    attemptSignIn: signIn,
    dashboardMarkup: dashboardMarkup,
    onAppForeground: onAppForeground,
    refreshDashboard: refreshDashboard,
    editMarkup: editMarkup,
    renderProductMedia: renderProductMedia,
    renderOfficialProductPhotos: renderOfficialProductPhotos,
    renderAdminOfficialProductPhotos: renderAdminOfficialProductPhotos,
    deleteOfficialPhoto: deleteOfficialPhoto,
    setTab: setTab,
    setAllFilterMode: setAllFilterMode,
    updateAllSearch: updateAllSearch,
    selectAllBrand: selectAllBrand,
    selectAllProduct: selectAllProduct,
    updateAllCountry: updateAllCountry,
    searchAllSubmissions: searchAllSubmissions,
    clearAllSubmissionsSearch: clearAllSubmissionsSearch,
    approve: approve,
    reject: reject,
    remove: remove,
    edit: edit,
    saveEdit: saveEdit,
    backToDashboard: backToDashboard,
    captureOfficialPhoto: captureOfficialPhoto,
    uploadOfficialPhoto: uploadOfficialPhoto,
    captureBrandLogo: captureBrandLogo,
    uploadBrandLogo: uploadBrandLogo,
    onPhotoCaptured: onPhotoCaptured,
    onPhotoFailed: onPhotoFailed,
    logout: logout
  };
})();