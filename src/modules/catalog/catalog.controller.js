import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import { resolveLanguage } from "../translation/translation.service.js";

import {
  createCategoryService,
  getCategoriesService,
  getCategoryByIdService,
  updateCategoryService,
  updateCategoryStatusService,
  deleteCategoryService,
  getCategoryOptionsService,
  createBrandService,
  getBrandsService,
  getBrandByIdService,
  updateBrandService,
  updateBrandStatusService,
  deleteBrandService,
  getBrandOptionsService,
  createCatalogModelService,
  getCatalogModelsService,
  getCatalogModelByIdService,
  updateCatalogModelService,
  updateCatalogModelStatusService,
  deleteCatalogModelService,
  getCatalogModelOptionsService,
  createVariantService,
  getVariantsService,
  getVariantByIdService,
  updateVariantService,
  updateVariantStatusService,
  deleteVariantService,
  getVariantOptionsService,
  createFacetOptionService,
  getFacetOptionsService,
  getFacetOptionOptionsService,
  updateFacetOptionService,
  updateFacetOptionStatusService,
  deleteFacetOptionService,
  getCatalogOverviewService,
  getCatalogMegaMenuService,
} from "./catalog.service.js";

/*
|--------------------------------------------------------------------------
| Category controllers
|--------------------------------------------------------------------------
*/

export const createCategory = asyncHandler(async (req, res) => {
  const category = await createCategoryService({
    ...req.validated.body,
    categoryImage: req.uploadedFiles?.categoryImage,
    megaMenuImage: req.uploadedFiles?.megaMenuImage,
  });

  return ApiResponse(
    res,
    201,
    category,
    "Category created successfully",
  );
});

export const getCategories = asyncHandler(async (req, res) => {
  const result = await getCategoriesService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Categories fetched successfully",
  );
});

export const getCategoryOptions = asyncHandler(
  async (req, res) => {
    const categories = await getCategoryOptionsService(
      req.validated.query,
      resolveLanguage(req),
    );

    return ApiResponse(
      res,
      200,
      categories,
      "Category options fetched successfully",
    );
  },
);

export const getCategoryById = asyncHandler(
  async (req, res) => {
    const category = await getCategoryByIdService(
      req.validated.params.categoryId,
    );

    return ApiResponse(
      res,
      200,
      category,
      "Category fetched successfully",
    );
  },
);

export const updateCategory = asyncHandler(
  async (req, res) => {
    const category = await updateCategoryService(
      req.validated.params.categoryId,
      {
        ...req.validated.body,
        newCategoryImage: req.uploadedFiles?.categoryImage,
        newMegaMenuImage: req.uploadedFiles?.megaMenuImage,
      },
    );

    return ApiResponse(
      res,
      200,
      category,
      "Category updated successfully",
    );
  },
);

export const updateCategoryStatus = asyncHandler(
  async (req, res) => {
    const category = await updateCategoryStatusService(
      req.validated.params.categoryId,
      req.validated.body.status,
    );

    return ApiResponse(
      res,
      200,
      category,
      "Category status updated successfully",
    );
  },
);

export const deleteCategory = asyncHandler(
  async (req, res) => {
    await deleteCategoryService(
      req.validated.params.categoryId,
    );

    return ApiResponse(
      res,
      200,
      null,
      "Category deleted successfully",
    );
  },
);

/*
|--------------------------------------------------------------------------
| Brand controllers
|--------------------------------------------------------------------------
*/

export const createBrand = asyncHandler(async (req, res) => {
  const brand = await createBrandService({
    ...req.validated.body,
    brandLogo: req.uploadedFile,
  });

  return ApiResponse(
    res,
    201,
    brand,
    "Brand created successfully",
  );
});

export const getBrands = asyncHandler(async (req, res) => {
  const result = await getBrandsService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Brands fetched successfully",
  );
});

export const getBrandOptions = asyncHandler(
  async (req, res) => {
    const brands = await getBrandOptionsService(
      req.validated.query,
      resolveLanguage(req),
    );

    return ApiResponse(
      res,
      200,
      brands,
      "Brand options fetched successfully",
    );
  },
);

export const getBrandById = asyncHandler(
  async (req, res) => {
    const brand = await getBrandByIdService(
      req.validated.params.brandId,
    );

    return ApiResponse(
      res,
      200,
      brand,
      "Brand fetched successfully",
    );
  },
);

export const updateBrand = asyncHandler(async (req, res) => {
  const brand = await updateBrandService(
    req.validated.params.brandId,
    {
      ...req.validated.body,
      newBrandLogo: req.uploadedFile,
    },
  );

  return ApiResponse(
    res,
    200,
    brand,
    "Brand updated successfully",
  );
});

export const updateBrandStatus = asyncHandler(
  async (req, res) => {
    const brand = await updateBrandStatusService(
      req.validated.params.brandId,
      req.validated.body.status,
    );

    return ApiResponse(
      res,
      200,
      brand,
      "Brand status updated successfully",
    );
  },
);

export const deleteBrand = asyncHandler(async (req, res) => {
  await deleteBrandService(req.validated.params.brandId);

  return ApiResponse(
    res,
    200,
    null,
    "Brand deleted successfully",
  );
});

/*
|--------------------------------------------------------------------------
| Catalog model controllers
|--------------------------------------------------------------------------
*/

export const createCatalogModel = asyncHandler(
  async (req, res) => {
    const catalogModel = await createCatalogModelService(
      req.validated.body,
    );

    return ApiResponse(
      res,
      201,
      catalogModel,
      "Catalog model created successfully",
    );
  },
);

export const getCatalogModels = asyncHandler(
  async (req, res) => {
    const result = await getCatalogModelsService(
      req.validated.query,
    );

    return ApiResponse(
      res,
      200,
      result,
      "Catalog models fetched successfully",
    );
  },
);

export const getCatalogModelOptions = asyncHandler(
  async (req, res) => {
    const models = await getCatalogModelOptionsService(
      req.validated.query,
      resolveLanguage(req),
    );

    return ApiResponse(
      res,
      200,
      models,
      "Catalog model options fetched successfully",
    );
  },
);

export const getCatalogModelById = asyncHandler(
  async (req, res) => {
    const catalogModel = await getCatalogModelByIdService(
      req.validated.params.catalogModelId,
    );

    return ApiResponse(
      res,
      200,
      catalogModel,
      "Catalog model fetched successfully",
    );
  },
);

export const updateCatalogModel = asyncHandler(
  async (req, res) => {
    const catalogModel = await updateCatalogModelService(
      req.validated.params.catalogModelId,
      req.validated.body,
    );

    return ApiResponse(
      res,
      200,
      catalogModel,
      "Catalog model updated successfully",
    );
  },
);

export const updateCatalogModelStatus = asyncHandler(
  async (req, res) => {
    const catalogModel =
      await updateCatalogModelStatusService(
        req.validated.params.catalogModelId,
        req.validated.body.status,
      );

    return ApiResponse(
      res,
      200,
      catalogModel,
      "Catalog model status updated successfully",
    );
  },
);

export const deleteCatalogModel = asyncHandler(
  async (req, res) => {
    await deleteCatalogModelService(
      req.validated.params.catalogModelId,
    );

    return ApiResponse(
      res,
      200,
      null,
      "Catalog model deleted successfully",
    );
  },
);

/*
|--------------------------------------------------------------------------
| Variant controllers
|--------------------------------------------------------------------------
*/

export const createVariant = asyncHandler(async (req, res) => {
  const variant = await createVariantService(
    req.validated.body,
  );

  return ApiResponse(
    res,
    201,
    variant,
    "Variant created successfully",
  );
});

export const getVariants = asyncHandler(async (req, res) => {
  const result = await getVariantsService(
    req.validated.query,
  );

  return ApiResponse(
    res,
    200,
    result,
    "Variants fetched successfully",
  );
});

export const getVariantOptions = asyncHandler(
  async (req, res) => {
    const variants = await getVariantOptionsService(
      req.validated.query,
      resolveLanguage(req),
    );

    return ApiResponse(
      res,
      200,
      variants,
      "Variant options fetched successfully",
    );
  },
);

export const getVariantById = asyncHandler(
  async (req, res) => {
    const variant = await getVariantByIdService(
      req.validated.params.variantId,
    );

    return ApiResponse(
      res,
      200,
      variant,
      "Variant fetched successfully",
    );
  },
);

export const updateVariant = asyncHandler(
  async (req, res) => {
    const variant = await updateVariantService(
      req.validated.params.variantId,
      req.validated.body,
    );

    return ApiResponse(
      res,
      200,
      variant,
      "Variant updated successfully",
    );
  },
);

export const updateVariantStatus = asyncHandler(
  async (req, res) => {
    const variant = await updateVariantStatusService(
      req.validated.params.variantId,
      req.validated.body.status,
    );

    return ApiResponse(
      res,
      200,
      variant,
      "Variant status updated successfully",
    );
  },
);

export const deleteVariant = asyncHandler(
  async (req, res) => {
    await deleteVariantService(
      req.validated.params.variantId,
    );

    return ApiResponse(
      res,
      200,
      null,
      "Variant deleted successfully",
    );
  },
);

/*
|--------------------------------------------------------------------------
| Body type / facet option controllers
|--------------------------------------------------------------------------
*/

export const createFacetOption = asyncHandler(async (req, res) => {
  const facetOption = await createFacetOptionService(req.validated.body);

  return ApiResponse(
    res,
    201,
    facetOption,
    "Body type option created successfully",
  );
});

export const getFacetOptions = asyncHandler(async (req, res) => {
  const result = await getFacetOptionsService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Body type options fetched successfully",
  );
});

export const getFacetOptionOptions = asyncHandler(async (req, res) => {
  const options = await getFacetOptionOptionsService(
    req.validated.query,
    resolveLanguage(req),
  );

  return ApiResponse(
    res,
    200,
    options,
    "Body type option list fetched successfully",
  );
});

export const updateFacetOption = asyncHandler(async (req, res) => {
  const facetOption = await updateFacetOptionService(
    req.validated.params.facetOptionId,
    req.validated.body,
  );

  return ApiResponse(
    res,
    200,
    facetOption,
    "Body type option updated successfully",
  );
});

export const updateFacetOptionStatus = asyncHandler(async (req, res) => {
  const facetOption = await updateFacetOptionStatusService(
    req.validated.params.facetOptionId,
    req.validated.body.status,
  );

  return ApiResponse(
    res,
    200,
    facetOption,
    "Body type option status updated successfully",
  );
});

export const deleteFacetOption = asyncHandler(async (req, res) => {
  await deleteFacetOptionService(req.validated.params.facetOptionId);

  return ApiResponse(
    res,
    200,
    null,
    "Body type option deleted successfully",
  );
});

/*
|--------------------------------------------------------------------------
| Overview controller
|--------------------------------------------------------------------------
*/

export const getCatalogOverview = asyncHandler(
  async (req, res) => {
    const overview = await getCatalogOverviewService();

    return ApiResponse(
      res,
      200,
      overview,
      "Catalog overview fetched successfully",
    );
  },
);

/*
|--------------------------------------------------------------------------
| Public catalog mega menu controller
|--------------------------------------------------------------------------
*/

export const getCatalogMegaMenu = asyncHandler(async (req, res) => {
  const menu = await getCatalogMegaMenuService(resolveLanguage(req));

  return ApiResponse(
    res,
    200,
    menu,
    "Catalog mega menu fetched successfully",
  );
});
