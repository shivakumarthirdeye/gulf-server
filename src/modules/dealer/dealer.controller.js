import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as dealerService from "./dealer.service.js";
import Dealer from "./dealer.model.js";
import { deleteFile, uploadFile } from "../../utils/fileStorage.js";
import ApiError from "../../utils/ApiError.js";

/*
|--------------------------------------------------------------------------
| GET DEALER DRAFT
|--------------------------------------------------------------------------
*/

export const getDraft = asyncHandler(async (req, res) => {
  const dealer =
    await dealerService.getOrCreateDraft(
      req.user._id
    );


  return ApiResponse(
    res,
    200,
    dealer,
    "Draft fetched successfully"
  );

});
// [SERVER] add to /Users/personal/Desktop/Gulf-server/gulf-server/src/modules/dealer/dealer.controller.js
// (append these — keep existing imports/exports above)

/*
|--------------------------------------------------------------------------
| GET DEALER PROFILE
|--------------------------------------------------------------------------
*/

export const getProfile = asyncHandler(async (req, res) => {
  const profile = await dealerService.getProfile(req.user._id);

  return ApiResponse(
    res,
    200,
    profile,
    "Profile fetched successfully"
  );
});

/*
|--------------------------------------------------------------------------
| GET ACTIVE SUBSCRIPTION
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| GET ACTIVE SUBSCRIPTION
|--------------------------------------------------------------------------
*/

export const getSubscription = asyncHandler(async (req, res) => {
  const subscription = await dealerService.getSubscription(req.user._id);

  return ApiResponse(
    res,
    200,
    subscription,
    subscription
      ? "Subscription fetched successfully"
      : "No active subscription found"
  );
});

export const getBillingHistory = asyncHandler(async (req, res) => {
  const history = await dealerService.getBillingHistory(req.user._id);

  return ApiResponse(
    res,
    200,
    history,
    "Billing history fetched successfully"
  );
});

/*
|--------------------------------------------------------------------------
| UPDATE DEALER PROFILE
|--------------------------------------------------------------------------
*/

export const updateProfile = asyncHandler(async (req, res) => {
  const profile = await dealerService.updateProfile(
    req.user._id,
    req.validated?.body || req.body
  );

  return ApiResponse(
    res,
    200,
    profile,
    "Profile updated successfully"
  );
});





/*
|--------------------------------------------------------------------------
| SAVE DEALER DRAFT
|--------------------------------------------------------------------------
*/



export const patchDraft = asyncHandler(async (req, res) => {
  const dealer =
    await dealerService.saveDraft(
      req.user._id,
      req.body
    );

  return ApiResponse(
    res,
    200,
    dealer,
    "Draft saved successfully"
  );

});



/*
|--------------------------------------------------------------------------
| GET SUBSCRIPTION PLANS
|--------------------------------------------------------------------------
*/

export const getPlans = asyncHandler(async (req, res) => {

  const plans =
    await dealerService.getBusinessPagePlans(req.user.countryIso);


  return ApiResponse(
    res,
    200,
    plans,
    "Plans fetched"
  );

});



/*
|--------------------------------------------------------------------------
| GET ADDON PLANS
|--------------------------------------------------------------------------
*/

export const getAddOnPlans = asyncHandler(async (req, res) => {


  const plans =
    await dealerService.getFeaturedAddOnPlans(req.user.countryIso);


  return ApiResponse(
    res,
    200,
    plans,
    "Addon plans fetched"
  );

});

export const getRenewalReview = asyncHandler(async (req, res) => {
  const review = await dealerService.getRenewalReview(
    req.user._id,
    req.query.planId
  );

  return ApiResponse(
    res,
    200,
    review,
    "Renewal review fetched"
  );
});



/*
|--------------------------------------------------------------------------
| SUBMIT SELECTED PLAN
|--------------------------------------------------------------------------
*/

export const submitPlan = asyncHandler(async(req,res)=>{
  const {
    dealerId,
    planId,
    durationDays,
    addOnPlanIds = [],
    renewalMode = false,
    selectedListingIds = [],
    selectedAdvertisementIdsByType = {},
  } = req.body;


  if(!dealerId){
    return ApiResponse(
      res,
      400,
      null,
      "dealerId is required"
    );
  }


  if(!planId){
    return ApiResponse(
      res,
      400,
      null,
      "planId is required"
    );
  }


  if(!durationDays){
    return ApiResponse(
      res,
      400,
      null,
      "durationDays is required"
    );
  }


  const result =
    await dealerService.submitPlan(
      dealerId,
      req.user._id,
      planId,
      durationDays,
      addOnPlanIds,
      {
        renewalMode,
        selectedListingIds,
        selectedAdvertisementIdsByType,
      }
    );


  return ApiResponse(
    res,
    200,
    result,
    "Plan submitted"
  );

});


/*
|--------------------------------------------------------------------------
| PAYMENT + FINAL SUBMISSION
|--------------------------------------------------------------------------
*/

export const pay = asyncHandler(async (req, res) => {
  const {
    dealerId,
    paymentMethod
  } = req.body;



  const result =
    await dealerService.processPayment(
      dealerId,
      req.user._id,
      paymentMethod
    );


  return ApiResponse(
    res,
    200,
    result,
    "Payment completed successfully"
  );

});

/*
|--------------------------------------------------------------------------
| RESUBMIT REJECTED / INCOMPLETE APPLICATION
|--------------------------------------------------------------------------
*/

export const resubmit = asyncHandler(async (req, res) => {
  const dealer = await dealerService.resubmitApplication(req.user._id);

  return ApiResponse(
    res,
    200,
    dealer,
    "Dealer application resubmitted successfully"
  );
});

export const deleteProfile = asyncHandler(async (req, res) => {
  const result = await dealerService.deleteMyDealerProfile({
    userId: req.user._id,
    reason: req.body?.reason || "",
  });

  return ApiResponse(
    res,
    200,
    result,
    "Dealer profile deleted successfully"
  );
});

export const checkDealerProfile = asyncHandler(
  async (req, res) => {

    const userId = req.user._id;

    const dealer = await Dealer.findOne({
      user: userId,
      isDeleted: { $ne: true },
      status: { $ne: "DRAFT" },
    });

    return res.status(200).json({
      success: true,
      exists: Boolean(dealer),
    });

  }
);

/*
|--------------------------------------------------------------------------
| DEALER STATUS
|--------------------------------------------------------------------------
*/

export const getStatus = asyncHandler(async (req, res) => {


  const status =
    await dealerService.getStatus(
      req.user._id
    );


  return ApiResponse(
    res,
    200,
    status,
    "Status fetched"
  );

});

export const uploadDealerDocument = async (req,res,next)=>{

try {


if(!req.file){

 throw new ApiError(
 400,
 "Document file required"
 );

}


const dealer =
 await dealerService.getOrCreateDraft(
  req.user._id
 );



if (dealer.status === "APPROVED") {
 throw new ApiError(
  403,
  "Trade License Certificate cannot be changed after approval"
 );
}

const oldTradeLicense = dealer.documents.find(
 (document) =>
  document.type === "TRADE_LICENSE_CERTIFICATE" ||
  document.name === "Trade Licence Certificate" ||
  document.name === "Trade License Certificate"
);

const uploaded =
await uploadFile({

 file:req.file,

 folder:"dealer-documents"

});



if (oldTradeLicense?.key) {
 await deleteFile(oldTradeLicense.key);
}

dealer.documents = dealer.documents.filter(
 (document) =>
  document.type !== "TRADE_LICENSE_CERTIFICATE" &&
  document.name !== "Trade Licence Certificate" &&
  document.name !== "Trade License Certificate"
);

dealer.documents.push({

 name:"Trade License Certificate",

 url:uploaded.url,

 key:uploaded.key,

 type:"TRADE_LICENSE_CERTIFICATE",

 status:"PENDING",

});

dealer.business = {
 ...(dealer.business || {}),
 tradeLicenseUrl: uploaded.url,
};



await dealer.save();



res.status(200).json({

 success:true,

 message:"Document uploaded successfully",

 data:{
  documents: dealer.documents,
  tradeLicenseUrl: uploaded.url,
  tradeLicenseDocument: dealer.documents[dealer.documents.length - 1],
 }

});


}
catch(error){

next(error);

}
};

export const updateLogo = asyncHandler(async (req, res) => {
  const profile = await dealerService.updateLogo(
    req.user._id,
    req.file
  );

  return ApiResponse(
    res,
    200,
    profile,
    "Logo updated successfully"
  );
});

export const updateCoverBanner = asyncHandler(async (req, res) => {
  const profile = await dealerService.updateCoverBanner(
    req.user._id,
    req.file
  );

  return ApiResponse(
    res,
    200,
    profile,
    "Cover banner updated successfully"
  );
});

export const uploadShowroomGallery = asyncHandler(async (req, res) => {
  const profile = await dealerService.uploadShowroomGallery(
    req.user._id,
    req.files || []
  );

  return ApiResponse(
    res,
    200,
    profile,
    "Showroom gallery updated successfully"
  );
});

export const removeShowroomGalleryImage = asyncHandler(async (req, res) => {
  const profile = await dealerService.removeShowroomGalleryImage(
    req.user._id,
    req.body || {}
  );

  return ApiResponse(
    res,
    200,
    profile,
    "Showroom image removed successfully"
  );
});

export const startTourVideoMultipartUpload = asyncHandler(async (req, res) => {
  const upload = await dealerService.startTourVideoMultipartUpload(
    req.user._id,
    req.body
  );

  return ApiResponse(res, 200, upload, "Video upload started successfully");
});

export const getTourVideoMultipartPartUrl = asyncHandler(async (req, res) => {
  const part = await dealerService.getTourVideoMultipartPartUrl(
    req.user._id,
    req.body
  );

  return ApiResponse(res, 200, part, "Video part upload URL generated successfully");
});

export const completeTourVideoMultipartUpload = asyncHandler(async (req, res) => {
  const profile = await dealerService.completeTourVideoMultipartUpload(
    req.user._id,
    req.body
  );

  return ApiResponse(res, 200, profile, "Showroom tour video uploaded successfully");
});

export const abortTourVideoMultipartUpload = asyncHandler(async (req, res) => {
  const result = await dealerService.abortTourVideoMultipartUpload(
    req.user._id,
    req.body
  );

  return ApiResponse(res, 200, result, "Video upload aborted successfully");
});
