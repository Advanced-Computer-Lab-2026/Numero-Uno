const courseOfferingService = require('../services/courseOfferingService');

const createCourseOffering = async (req, res) => {
  try {
    const offering = await courseOfferingService.createCourseOffering(req.body);

    res.status(201).json(offering);
  } catch (error) {
    res.status(400).json({
      message: error.message,
    });
  }
};

module.exports = {
  createCourseOffering,
};