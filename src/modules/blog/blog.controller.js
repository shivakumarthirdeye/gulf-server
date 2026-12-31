import asyncHandler from "../../utils/asyncHandler.js";
import * as blogService from "./blog.service.js";

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

// Admin
export const createBlog = asyncHandler(async (req, res) => ok(res, await blogService.createBlog(req.body, req.file), 201));
export const updateBlog = asyncHandler(async (req, res) => ok(res, await blogService.updateBlog(req.params.id, req.body, req.file)));
export const getAdminBlog = asyncHandler(async (req, res) => ok(res, await blogService.getAdminBlog(req.params.id)));
export const listAdminBlogs = asyncHandler(async (req, res) => ok(res, await blogService.listAdminBlogs(req.query)));
export const setBlogStatus = asyncHandler(async (req, res) => ok(res, await blogService.setBlogStatus(req.params.id, req.body.status)));
export const deleteBlog = asyncHandler(async (req, res) => {
  await blogService.deleteBlog(req.params.id);
  ok(res, { deleted: true });
});

// Public
export const listPublicBlogs = asyncHandler(async (req, res) => ok(res, await blogService.listPublicBlogs(req.query, req.headers)));
export const getPublicBlog = asyncHandler(async (req, res) => ok(res, await blogService.getPublicBlogBySlug(req.params.slug, req.query, req.headers)));